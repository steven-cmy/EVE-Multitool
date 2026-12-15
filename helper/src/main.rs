use std::path::PathBuf;

use eve_helper::paths::default_log_dir;
use eve_helper::server::{origin_of, serve, spawn_feeder, Shared};
use eve_helper::tail::Tailer;
use rand::RngExt;
use serde::{Deserialize, Serialize};

const DEFAULT_PORT: u16 = 47821;
const HELP: &str =
    "EVE helper: follows the EVE Gamelogs folder and forwards combat lines to your browser.

Usage: eve-helper [options]
  --dir <path>      Gamelogs folder (saved for next time; default: <Documents>/EVE/logs/Gamelogs,
                    or the Steam Proton / older macOS location when that exists)
  --port <n>        local port (default 47821)
  --site <url>      address of the web page, e.g. https://example.org/tools (saved for next time)
  --backend <url>   address of the team-room service (saved for next time)
  --origin <url>    also accept pages from this origin (repeatable, saved for next time)
  --no-open         do not open the browser
  --reset-token     create a new pairing token
  --version, --help
";

#[derive(Default, Serialize, Deserialize)]
struct Config {
    token: String,
    #[serde(default)]
    site: Option<String>,
    #[serde(default)]
    backend: Option<String>,
    #[serde(default)]
    origins: Vec<String>,
    #[serde(default)]
    dir: Option<PathBuf>,
}

fn config_path() -> Option<PathBuf> {
    dirs::config_dir().map(|d| d.join("eve-multitool-helper").join("config.json"))
}

fn load_config() -> Config {
    config_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_config(c: &Config) {
    if let Some(p) = config_path() {
        if let Some(d) = p.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        if let Ok(s) = serde_json::to_string_pretty(c) {
            let _ = std::fs::write(p, s);
        }
    }
}

fn new_token() -> String {
    const HEX: &[u8] = b"0123456789abcdef";
    let mut rng = rand::rng();
    (0..32)
        .map(|_| HEX[rng.random_range(0..HEX.len())] as char)
        .collect()
}

fn open_browser(url: &str) {
    let result = if cfg!(target_os = "windows") {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open").arg(url).spawn()
    } else {
        std::process::Command::new("xdg-open").arg(url).spawn()
    };
    if result.is_err() {
        println!("Could not open the browser; open the link above yourself.");
    }
}

#[tokio::main]
async fn main() {
    let mut dir: Option<PathBuf> = None;
    let mut port = DEFAULT_PORT;
    let mut site: Option<String> = None;
    let mut backend: Option<String> = None;
    let mut origins: Vec<String> = Vec::new();
    let (mut no_open, mut reset) = (false, false);
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--dir" => dir = args.next().map(PathBuf::from),
            "--port" => {
                port = args
                    .next()
                    .and_then(|p| p.parse().ok())
                    .unwrap_or(DEFAULT_PORT)
            }
            "--site" => site = args.next(),
            "--backend" => backend = args.next(),
            "--origin" => origins.extend(args.next()),
            "--no-open" => no_open = true,
            "--reset-token" => reset = true,
            "--version" => return println!("eve-helper {}", env!("CARGO_PKG_VERSION")),
            _ => return print!("{HELP}"),
        }
    }
    let mut cfg = load_config();
    if cfg.token.len() < 32 || reset {
        cfg.token = new_token();
    }
    if site.is_some() {
        cfg.site = site.map(|s| s.trim_end_matches('/').to_string());
    }
    if backend.is_some() {
        cfg.backend = backend.map(|s| s.trim_end_matches('/').to_string());
    }
    if let Some(d) = &dir {
        cfg.dir = Some(d.clone());
    }
    for o in origins {
        let o = o.trim_end_matches('/').to_string();
        if !cfg.origins.contains(&o) {
            cfg.origins.push(o);
        }
    }
    save_config(&cfg);

    let Some(dir) = cfg.dir.clone().or_else(default_log_dir) else {
        return eprintln!(
            "Cannot find your Documents folder; pass the Gamelogs folder with --dir."
        );
    };
    if !dir.is_dir() {
        eprintln!(
            "Note: {} does not exist yet; waiting for it. Use --dir <folder> if your logs are elsewhere (it is remembered).",
            dir.display()
        );
    }
    let listener = match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
        Ok(l) => l,
        Err(e) => return eprintln!("Cannot listen on 127.0.0.1:{port} ({e}). Is the helper already running? Use --port to pick another port."),
    };
    let mut extra = cfg.origins.clone();
    if let Some(s) = &cfg.site {
        if let Some(origin) = origin_of(s) {
            extra.push(origin);
        }
    }
    let shared = Shared::new(
        port,
        cfg.token.clone(),
        extra,
        cfg.backend.clone(),
        cfg.site.clone(),
    );
    spawn_feeder(shared.clone(), Tailer::new(dir.clone()));

    let fragment = format!("#helper={port}.{}", cfg.token);
    println!("EVE helper {}", env!("CARGO_PKG_VERSION"));
    println!("Following: {}", dir.display());
    println!("Listening on 127.0.0.1:{port} (this computer only)");
    match &cfg.site {
        Some(site) => {
            let url = format!("{site}/log-live{fragment}");
            println!("Open this link to pair your browser:\n  {url}");
            if !no_open {
                open_browser(&url);
            }
        }
        None => println!("Pairing code (add it to the web page address as {fragment}); run once with --site <web page address> to get a ready link."),
    }
    println!("Safari and other browsers that cannot reach the helper from the website: open http://127.0.0.1:{port}/ instead.");
    println!("Keep this window open while you play. Press Ctrl+C to stop.");
    tokio::select! {
        r = serve(listener, shared) => if let Err(e) = r { eprintln!("server stopped: {e}") },
        _ = tokio::signal::ctrl_c() => {}
    }
}
