//! TinyASR'ı ayrı bir süreçte çalıştıran ince sarmalayıcı (stdin/stdout protokolü).
//! stdin  : `OPEN\t<id>\t<live|file>\t<beam>\t<bağlam>\n`, `PUSH\t<id>\t<bayt>\n<s16le 16 kHz mono>`,
//!          `FIN\t<id>\n`, `DROP\t<id>\n`, `QUIT\n`
//! stdout : satır başına bir JSON olayı.
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Instant;
use tinyasr::{Event, Models, Options, Session, Transcription, Word};

enum Msg {
    Push(Vec<f32>),
    Finish,
}

fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2);
    o.push('"');
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            '\n' => o.push_str("\\n"),
            c if (c as u32) < 32 => o.push_str(&format!("\\u{:04x}", c as u32)),
            c => o.push(c),
        }
    }
    o.push('"');
    o
}

fn words(ws: &[Word]) -> String {
    let v: Vec<String> = ws
        .iter()
        .map(|w| format!("{{\"text\":{},\"start\":{:.3},\"end\":{:.3},\"join\":{}}}", esc(&w.text), w.start, w.end, w.join))
        .collect();
    format!("[{}]", v.join(","))
}

fn emit(s: String) {
    let mut out = std::io::stdout().lock();
    if writeln!(out, "{s}").and_then(|_| out.flush()).is_err() {
        std::process::exit(0); // ana süreç kapandı
    }
}

fn emit_event(id: &str, e: Event) {
    let id = esc(id);
    emit(match e {
        Event::Commit(w) => format!("{{\"ev\":\"commit\",\"id\":{id},\"words\":{}}}", words(&w)),
        Event::Replace(w) => format!("{{\"ev\":\"replace\",\"id\":{id},\"words\":{}}}", words(&w)),
        Event::Partial { open, tail } => {
            format!("{{\"ev\":\"partial\",\"id\":{id},\"open\":{},\"tail\":{}}}", words(&open), words(&tail))
        }
        Event::Eou { at, p } => format!("{{\"ev\":\"eou\",\"id\":{id},\"at\":{at:.3},\"p\":{p:.3}}}"),
    });
}

fn fail(id: &str, e: &str) {
    emit(format!("{{\"ev\":\"error\",\"id\":{},\"message\":{}}}", esc(id), esc(e)));
}

fn run_live(m: &'static Models, id: &str, beam: usize, ctx: &str, rx: Receiver<Msg>) {
    let t0 = Instant::now();
    let opt = Options { clock: Some(Box::new(move || t0.elapsed().as_secs_f64())), beam, low_cpu: true, ..Options::default() };
    let mut s = match Session::new(m, "tr", opt) {
        Ok(s) => s,
        Err(e) => return fail(id, &e),
    };
    if !ctx.is_empty() {
        s.set_context(&[(ctx, 1.0)], 1.5);
    }
    for msg in rx {
        match msg {
            Msg::Push(pcm) => {
                for e in s.push(&pcm) {
                    emit_event(id, e);
                }
                emit(format!("{{\"ev\":\"ack\",\"id\":{}}}", esc(id)));
            }
            Msg::Finish => {
                for e in s.finish() {
                    emit_event(id, e);
                }
                return emit(format!("{{\"ev\":\"done\",\"id\":{}}}", esc(id)));
            }
        }
    }
}

fn run_file(m: &'static Models, id: &str, beam: usize, ctx: &str, rx: Receiver<Msg>) {
    let mut f = match Transcription::new(m, "tr", beam) {
        Ok(f) => f,
        Err(e) => return fail(id, &e),
    };
    if !ctx.is_empty() {
        f.set_context(&[(ctx, 1.0)], 1.5);
    }
    for msg in rx {
        let last = matches!(msg, Msg::Finish);
        match msg {
            Msg::Push(pcm) => f.push(&pcm),
            Msg::Finish => f.finish(),
        }
        while let Some(w) = f.next() {
            emit(format!("{{\"ev\":\"commit\",\"id\":{},\"words\":{},\"at\":{:.2}}}", esc(id), words(&w), f.position()));
        }
        if last {
            return emit(format!("{{\"ev\":\"done\",\"id\":{}}}", esc(id)));
        }
        emit(format!("{{\"ev\":\"ack\",\"id\":{},\"at\":{:.2}}}", esc(id), f.position()));
    }
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 5 {
        eprintln!("kullanım: pars-asr <asr.tzf> <silero_vad.onnx> <tinypar.tpar|-> <iş parçacığı>");
        std::process::exit(2);
    }
    let t = Instant::now();
    let mut m = Models::load_file(&a[1], &a[2]).unwrap_or_else(|e| {
        fail("", e);
        std::process::exit(3)
    });
    if a[3] != "-" {
        if let Err(e) = m.set_para_file(Some(std::path::Path::new(&a[3]))) {
            fail("", e);
        }
    }
    m.set_threads(a[4].parse().unwrap_or(2));
    let m: &'static Models = Box::leak(Box::new(m));
    let langs: Vec<String> = m.langs().iter().map(|l| esc(l)).collect();
    emit(format!(
        "{{\"ev\":\"ready\",\"version\":{},\"langs\":[{}],\"chunkMs\":{},\"loadMs\":{}}}",
        tinyasr::version(), langs.join(","), m.chunk_ms(), t.elapsed().as_millis()
    ));

    let mut live: HashMap<String, Sender<Msg>> = HashMap::new();
    let mut r = BufReader::with_capacity(1 << 16, std::io::stdin().lock());
    let mut line = String::new();
    loop {
        line.clear();
        if r.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        let p: Vec<&str> = line.trim_end_matches(['\r', '\n']).splitn(5, '\t').collect();
        let id = p.get(1).copied().unwrap_or("").to_string();
        match p[0] {
            "OPEN" => {
                let (tx, rx) = channel();
                let file = p.get(2) == Some(&"file");
                let beam = p.get(3).and_then(|b| b.parse().ok()).unwrap_or(4);
                let ctx = p.get(4).copied().unwrap_or("").to_string();
                let tid = id.clone();
                std::thread::Builder::new()
                    .stack_size(8 << 20)
                    .spawn(move || if file { run_file(m, &tid, beam, &ctx, rx) } else { run_live(m, &tid, beam, &ctx, rx) })
                    .expect("iş parçacığı");
                live.insert(id, tx);
            }
            "PUSH" => {
                let n: usize = p.get(2).and_then(|n| n.parse().ok()).unwrap_or(0);
                if n > 64 << 20 {
                    return fail(&id, "çok büyük ses parçası");
                }
                let mut b = vec![0u8; n];
                if r.read_exact(&mut b).is_err() {
                    return;
                }
                let pcm = b.chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0).collect();
                match live.get(&id) {
                    Some(tx) if tx.send(Msg::Push(pcm)).is_ok() => {}
                    _ => fail(&id, "oturum yok"),
                }
            }
            "FIN" => match live.remove(&id) {
                Some(tx) => { let _ = tx.send(Msg::Finish); }
                None => fail(&id, "oturum yok"),
            },
            "DROP" => { live.remove(&id); }
            "QUIT" => return,
            _ => fail(&id, "bilinmeyen komut"),
        }
    }
}
