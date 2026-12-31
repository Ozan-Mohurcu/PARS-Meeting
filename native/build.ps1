# TinyASR sarmalayıcısını derler. Rust araç zinciri proje içindeki .toolchain klasöründedir; sistem PATH'i değişmez.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
# .toolchain yoksa PATH'teki cargo kullanilir.
$cargo = "$root\.toolchain\cargo\bin\cargo.exe"
if (Test-Path $cargo) { $env:RUSTUP_HOME = "$root\.toolchain\rustup"; $env:CARGO_HOME = "$root\.toolchain\cargo"; $env:Path = "$root\.toolchain\cargo\bin;$env:Path" }
else { $c = Get-Command cargo -ErrorAction SilentlyContinue; if (-not $c) { throw 'Rust bulunamadi: https://rustup.rs' }; $cargo = $c.Source }
if (-not (Test-Path "$root\vendor\tinyasr\Cargo.toml")) { throw 'vendor\tinyasr yok: README, "Sesi yaziya dokmek icin"' }
$env:CARGO_TARGET_DIR = "$root\.tmp\target"
$p = Start-Process -FilePath $cargo -ArgumentList 'build','--release','-j','4','--manifest-path',"`"$root\native\pars-asr\Cargo.toml`"" -NoNewWindow -PassThru
$null = $p.Handle
try { $p.PriorityClass = 'BelowNormal' } catch {}
$p.WaitForExit()
if ($p.ExitCode -ne 0) { exit $p.ExitCode }
New-Item -ItemType Directory -Force "$root\bin" | Out-Null
Copy-Item "$root\.tmp\target\release\pars-asr.exe" "$root\bin\pars-asr.exe" -Force
"tamam: bin\pars-asr.exe"
