// SPDX-License-Identifier: Apache-2.0
//! Arquivo pequeno de estado de agente, relido so quando muda.
//!
//! O `sessions/<pid>.json` do Claude Code e lido a cada amostra de metricas
//! por dois leitores, o estado do turno e a deteccao da conversa, e a cada
//! segundo pela varredura da Barra de IA. Com varias sessoes paradas o
//! arquivo quase nunca muda, mas cada leitura custava abrir, ler e fechar.
//! Aqui um `stat` decide: mesma data de modificacao e mesmo tamanho devolvem
//! o texto guardado. Como no git, um arquivo modificado menos de um segundo
//! antes da leitura guardada nao vale: em sistema de arquivos com relogio
//! grosso, duas escritas seguidas podem ficar com a mesma data, e a segunda
//! se perderia. Esse arquivo e relido ate a leitura acontecer depois do
//! prazo.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant, SystemTime};

/// Maior registro de sessao aceito. O do Claude Code tem menos de 1 KiB.
pub const AGENT_RECORD_LIMIT: u64 = 64 * 1024;

/// Teto de entradas. Arquivos de sessoes que ja acabaram saem pelo uso mais
/// antigo quando o teto e atingido.
const MAX_ENTRIES: usize = 256;

/// Distancia minima entre a modificacao e a leitura para a leitura valer.
const RACY_WINDOW: Duration = Duration::from_secs(1);

struct Entry {
    modified: SystemTime,
    len: u64,
    text: Arc<str>,
    /// Hora do relogio de parede em que o texto foi lido do disco.
    read_at: SystemTime,
    used: Instant,
}

impl Entry {
    fn matches(&self, modified: SystemTime, len: u64) -> bool {
        self.modified == modified
            && self.len == len
            && self
                .read_at
                .duration_since(modified)
                .is_ok_and(|gap| gap >= RACY_WINDOW)
    }
}

fn entries() -> MutexGuard<'static, HashMap<PathBuf, Entry>> {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, Entry>>> = OnceLock::new();
    CACHE
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Texto do arquivo, ou `None` quando ele nao existe, nao e arquivo comum,
/// passa de `limit` bytes ou nao e UTF-8. So rele o disco quando a data de
/// modificacao ou o tamanho mudaram desde a ultima leitura.
pub fn read(path: &Path, limit: u64) -> Option<Arc<str>> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > limit {
        entries().remove(path);
        return None;
    }
    let modified = meta.modified().ok();
    if let Some(modified) = modified {
        let mut cache = entries();
        if let Some(entry) = cache
            .get_mut(path)
            .filter(|entry| entry.matches(modified, meta.len()))
        {
            entry.used = Instant::now();
            return Some(entry.text.clone());
        }
    }
    let read_at = SystemTime::now();
    let text: Arc<str> = std::fs::read_to_string(path).ok()?.into();
    // Sem data de modificacao nao ha como saber se mudou: le sempre. Uma
    // escrita entre o `stat` e a leitura guarda o texto novo com a data
    // velha, e a proxima chamada rele, porque a data ja nao confere.
    if let Some(modified) = modified {
        let mut cache = entries();
        if cache.len() >= MAX_ENTRIES && !cache.contains_key(path) {
            let oldest = cache
                .iter()
                .min_by_key(|(_, entry)| entry.used)
                .map(|(key, _)| key.clone());
            if let Some(oldest) = oldest {
                cache.remove(&oldest);
            }
        }
        cache.insert(
            path.to_path_buf(),
            Entry {
                modified,
                len: meta.len(),
                text: text.clone(),
                read_at,
                used: Instant::now(),
            },
        );
    }
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::Duration;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("oc-small-file-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn set_modified(path: &Path, at: SystemTime) {
        fs::OpenOptions::new()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(at)
            .unwrap();
    }

    #[test]
    fn rereads_when_the_file_changes() {
        let path = scratch("changes").join("1.json");
        fs::write(&path, r#"{"status":"busy"}"#).unwrap();
        let base = SystemTime::now() - Duration::from_secs(60);
        set_modified(&path, base);
        assert_eq!(read(&path, 1024).as_deref(), Some(r#"{"status":"busy"}"#));

        // Mesmo tamanho, data nova: o turno virou e precisa aparecer.
        fs::write(&path, r#"{"status":"idle"}"#).unwrap();
        set_modified(&path, base + Duration::from_millis(1));
        assert_eq!(read(&path, 1024).as_deref(), Some(r#"{"status":"idle"}"#));

        // Tamanho novo com a mesma data tambem rele.
        fs::write(&path, r#"{"status":"waiting"}"#).unwrap();
        set_modified(&path, base + Duration::from_millis(1));
        assert_eq!(
            read(&path, 1024).as_deref(),
            Some(r#"{"status":"waiting"}"#)
        );
    }

    #[test]
    fn same_date_and_size_come_from_memory() {
        let path = scratch("memory").join("2.json");
        let at = SystemTime::now() - Duration::from_secs(60);
        fs::write(&path, "aaaa").unwrap();
        set_modified(&path, at);
        assert_eq!(read(&path, 1024).as_deref(), Some("aaaa"));
        // Troca forjada que preserva data e tamanho: prova que o disco nao
        // foi lido de novo, que e o ganho deste modulo.
        fs::write(&path, "bbbb").unwrap();
        set_modified(&path, at);
        assert_eq!(read(&path, 1024).as_deref(), Some("aaaa"));
    }

    #[test]
    fn recent_writes_are_always_reread() {
        let path = scratch("recent").join("3.json");
        let at = SystemTime::now();
        fs::write(&path, "cccc").unwrap();
        set_modified(&path, at);
        assert_eq!(read(&path, 1024).as_deref(), Some("cccc"));
        // Mesma data e mesmo tamanho, mas a modificacao e de agora: num
        // relogio grosso esta pode ser uma segunda escrita, entao rele.
        fs::write(&path, "dddd").unwrap();
        set_modified(&path, at);
        assert_eq!(read(&path, 1024).as_deref(), Some("dddd"));
    }

    #[test]
    fn refuses_missing_large_and_non_files() {
        let dir = scratch("refuses");
        assert!(read(&dir.join("ausente.json"), 1024).is_none());
        assert!(read(&dir, 1024).is_none());
        let big = dir.join("grande.json");
        fs::write(&big, "x".repeat(2048)).unwrap();
        assert!(read(&big, 1024).is_none());
        // O limite vale tambem para o que ja estava guardado.
        let path = dir.join("cresce.json");
        fs::write(&path, "x").unwrap();
        assert!(read(&path, 1024).is_some());
        fs::write(&path, "x".repeat(2048)).unwrap();
        assert!(read(&path, 1024).is_none());
    }
}
