// SPDX-License-Identifier: Apache-2.0
//! Som proprio por acontecimento, pela ABA-15 da 0.8.1 e pela decisao 084.
//!
//! A pessoa escolhe um arquivo de audio para um dos sete acontecimentos. O
//! Rust abre o dialogo do sistema, decodifica o arquivo, confere a duracao,
//! junta os canais em um, reduz a taxa que passar de 48 kHz, iguala o pico ao
//! dos sons do Cialai e grava um WAV de 16 bits em
//! `alert-sounds/<chave>.wav`, na pasta de dados do app. Depois disso, tocar
//! nao depende do formato original nem do webview: o AppImage so le WAV.
//!
//! Nenhum caminho passa pela pagina. Ela manda so a chave, que vem de uma
//! lista fechada, e recebe o nome original e a duracao. O mapa
//! `alerts.files` das preferencias so muda por aqui; o `set_preferences`
//! mantem o que ja estava gravado.

use std::collections::BTreeMap;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{CODEC_TYPE_NULL, DecoderOptions};
use symphonia::core::errors::Error as DecodeFailure;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::prefs::PrefsState;

/// Os sete acontecimentos com som, na ordem da secao Avisos.
pub const ALERT_KEYS: [&str; 7] = [
    "approval",
    "delivered",
    "working",
    "error",
    "disconnected",
    "bell",
    "notify",
];
/// Extensoes aceitas. A lista e a mesma nos tres sistemas, porque quem
/// decodifica e o Rust.
pub const ACCEPTED_EXTENSIONS: [&str; 7] = ["wav", "mp3", "flac", "ogg", "oga", "aiff", "aif"];
/// Duracao maxima. Arquivo mais longo e recusado, sem corte.
pub const MAX_DURATION_MS: u32 = 10_000;
/// Folga para o enchimento que MP3 e Vorbis poem no fim do arquivo.
const DURATION_SLACK_MS: u64 = 100;
/// Tamanho maximo do arquivo de origem.
pub const MAX_SOURCE_BYTES: u64 = 10 * 1024 * 1024;
/// Taxa maxima do WAV gravado.
pub const MAX_RATE: u32 = 48_000;
/// Pico dos sons do Cialai no volume 100: o tom de 0,32 com a oitava de
/// cima a 15% dele.
pub const TARGET_PEAK: f32 = 0.37;
/// Abaixo disto o arquivo conta como silencio.
const SILENCE_PEAK: f32 = 1.0e-4;
/// Nome mostrado em Avisos, sempre como texto.
const NAME_MAX_CHARS: usize = 120;
const FOLDER: &str = "alert-sounds";

/// Arquivo escolhido para um acontecimento, como fica em `alerts.files`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertSoundFile {
    pub name: String,
    pub duration_ms: u32,
}

/// Motivo da recusa, como codigo que a pagina traduz.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    Format,
    TooBig,
    TooLong,
    Silent,
    Unreadable,
}

impl Refusal {
    pub fn code(self) -> &'static str {
        match self {
            Refusal::Format => "format",
            Refusal::TooBig => "too-big",
            Refusal::TooLong => "too-long",
            Refusal::Silent => "silent",
            Refusal::Unreadable => "unreadable",
        }
    }
}

/// Som convertido, pronto para virar WAV.
#[derive(Debug)]
pub struct Converted {
    pub samples: Vec<f32>,
    pub rate: u32,
}

impl Converted {
    pub fn duration_ms(&self) -> u32 {
        (self.samples.len() as u64 * 1000 / u64::from(self.rate.max(1))) as u32
    }
}

pub fn valid_key(key: &str) -> bool {
    ALERT_KEYS.contains(&key)
}

/// Extensao aceita, em minusculas, ou `None`.
pub fn accepted_extension(path: &Path) -> Option<String> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    ACCEPTED_EXTENSIONS
        .contains(&extension.as_str())
        .then_some(extension)
}

/// Nome mostrado: sem caracteres de controle e com no maximo 120 caracteres.
pub fn clean_name(value: &str) -> String {
    value
        .chars()
        .filter(|character| !character.is_control())
        .take(NAME_MAX_CHARS)
        .collect::<String>()
        .trim()
        .to_string()
}

/// Mapa lido do `preferences.json`: chave da lista, nome nao vazio e duracao
/// dentro do limite. O resto e descartado em silencio.
pub fn clean_files(value: Option<&serde_json::Value>) -> BTreeMap<String, AlertSoundFile> {
    let mut files = BTreeMap::new();
    let Some(map) = value.and_then(serde_json::Value::as_object) else {
        return files;
    };
    for (key, entry) in map {
        if !valid_key(key) {
            continue;
        }
        let name = entry
            .get("name")
            .and_then(serde_json::Value::as_str)
            .map(clean_name)
            .unwrap_or_default();
        let duration = entry.get("durationMs").and_then(serde_json::Value::as_u64);
        if name.is_empty() {
            continue;
        }
        let Some(duration) = duration.filter(|ms| *ms > 0 && *ms <= u64::from(MAX_DURATION_MS))
        else {
            continue;
        };
        files.insert(
            key.clone(),
            AlertSoundFile {
                name,
                duration_ms: duration as u32,
            },
        );
    }
    files
}

/// Decodifica, junta os canais, reduz a taxa e iguala o pico.
pub fn convert(bytes: Vec<u8>, extension: &str) -> Result<Converted, Refusal> {
    if bytes.len() as u64 > MAX_SOURCE_BYTES {
        return Err(Refusal::TooBig);
    }
    let stream = MediaSourceStream::new(Box::new(Cursor::new(bytes)), Default::default());
    let mut hint = Hint::new();
    hint.with_extension(extension);
    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            stream,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|_| Refusal::Format)?;
    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|track| track.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or(Refusal::Format)?;
    let track_id = track.id;
    let mut rate = track.codec_params.sample_rate.unwrap_or(0);
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|_| Refusal::Format)?;
    let mut mono: Vec<f32> = Vec::new();
    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(DecodeFailure::IoError(error))
                if error.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(DecodeFailure::ResetRequired) => break,
            Err(_) => return Err(Refusal::Unreadable),
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => decoded,
            // Um pacote estragado no meio nao derruba o arquivo inteiro.
            Err(DecodeFailure::DecodeError(_)) => continue,
            Err(_) => return Err(Refusal::Unreadable),
        };
        let spec = *decoded.spec();
        rate = spec.rate;
        let channels = spec.channels.count().max(1);
        let mut buffer = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        buffer.copy_interleaved_ref(decoded);
        mono.extend(
            buffer
                .samples()
                .chunks(channels)
                .map(|frame| frame.iter().sum::<f32>() / channels as f32),
        );
        // Para cedo: um arquivo longo nao e decodificado ate o fim.
        if rate > 0
            && mono.len() as u64 * 1000
                > (u64::from(MAX_DURATION_MS) + DURATION_SLACK_MS) * u64::from(rate)
        {
            return Err(Refusal::TooLong);
        }
    }
    if rate == 0 || mono.is_empty() {
        return Err(Refusal::Unreadable);
    }
    let (samples, rate) = if rate > MAX_RATE {
        (resample(&mono, rate, MAX_RATE), MAX_RATE)
    } else {
        (mono, rate)
    };
    let peak = samples
        .iter()
        .fold(0.0_f32, |peak, sample| peak.max(sample.abs()));
    if !peak.is_finite() || peak < SILENCE_PEAK {
        return Err(Refusal::Silent);
    }
    let scale = TARGET_PEAK / peak;
    let mut converted = Converted {
        samples: samples.into_iter().map(|sample| sample * scale).collect(),
        rate,
    };
    // O enchimento do fim entra na folga, mas nao no que se grava.
    let limit = (u64::from(MAX_DURATION_MS) * u64::from(rate) / 1000) as usize;
    converted.samples.truncate(limit.max(1));
    Ok(converted)
}

/// Reducao de taxa por interpolacao linear, com uma media curta antes para
/// nao dobrar o que passa da metade da taxa nova.
fn resample(samples: &[f32], from: u32, to: u32) -> Vec<f32> {
    let ratio = f64::from(from) / f64::from(to);
    let width = ratio.ceil().max(1.0) as usize;
    let smoothed: Vec<f32> = if width > 1 {
        (0..samples.len())
            .map(|index| {
                let end = (index + width).min(samples.len());
                samples[index..end].iter().sum::<f32>() / (end - index) as f32
            })
            .collect()
    } else {
        samples.to_vec()
    };
    let length = ((samples.len() as f64) / ratio).floor() as usize;
    (0..length)
        .map(|index| {
            let position = index as f64 * ratio;
            let base = position.floor() as usize;
            let next = (base + 1).min(smoothed.len() - 1);
            let fraction = (position - base as f64) as f32;
            smoothed[base] * (1.0 - fraction) + smoothed[next] * fraction
        })
        .collect()
}

/// WAV PCM de 16 bits, um canal.
pub fn encode_wav(converted: &Converted) -> Vec<u8> {
    let data_len = converted.samples.len() as u32 * 2;
    let mut bytes = Vec::with_capacity(44 + data_len as usize);
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + data_len).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16_u32.to_le_bytes());
    bytes.extend_from_slice(&1_u16.to_le_bytes());
    bytes.extend_from_slice(&1_u16.to_le_bytes());
    bytes.extend_from_slice(&converted.rate.to_le_bytes());
    bytes.extend_from_slice(&(converted.rate * 2).to_le_bytes());
    bytes.extend_from_slice(&2_u16.to_le_bytes());
    bytes.extend_from_slice(&16_u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&data_len.to_le_bytes());
    for sample in &converted.samples {
        let value = (sample.clamp(-1.0, 1.0) * 32767.0).round() as i16;
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}

/// Le o arquivo escolhido, com o limite de tamanho conferido antes de ler.
pub fn import(source: &Path) -> Result<(Converted, String), Refusal> {
    let extension = accepted_extension(source).ok_or(Refusal::Format)?;
    let size = fs::metadata(source).map_err(|_| Refusal::Unreadable)?.len();
    if size > MAX_SOURCE_BYTES {
        return Err(Refusal::TooBig);
    }
    let bytes = fs::read(source).map_err(|_| Refusal::Unreadable)?;
    let converted = convert(bytes, &extension)?;
    let name = source
        .file_name()
        .and_then(|name| name.to_str())
        .map(clean_name)
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| format!("som.{extension}"));
    Ok((converted, name))
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join(FOLDER))
}

fn stored_path(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    Ok(folder(app)?.join(format!("{key}.wav")))
}

/// Grava num temporario e troca de nome, para um som pela metade nunca tocar.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("sem pasta")?;
    fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let temporary = path.with_extension("wav.tmp");
    fs::write(&temporary, bytes).map_err(|error| error.to_string())?;
    fs::rename(&temporary, path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        error.to_string()
    })
}

fn save_files(
    app: &AppHandle,
    prefs: &PrefsState,
    change: impl FnOnce(&mut BTreeMap<String, AlertSoundFile>),
) -> Result<BTreeMap<String, AlertSoundFile>, String> {
    prefs.update(|next| {
        change(&mut next.alerts.files);
        next.save(app)?;
        Ok(next.alerts.files.clone())
    })
}

/// Abre o dialogo do sistema, converte e guarda o som de `key`. Devolve o
/// mapa novo, ou `None` quando a pessoa cancela. A recusa vem como codigo:
/// `format`, `too-big`, `too-long`, `silent` ou `unreadable`, e a escolha
/// anterior fica.
#[tauri::command(async)]
pub fn alert_sound_choose(
    app: AppHandle,
    prefs: State<'_, PrefsState>,
    key: String,
    title: Option<String>,
    filter: Option<String>,
) -> Result<Option<BTreeMap<String, AlertSoundFile>>, String> {
    if !valid_key(&key) {
        return Err("key".into());
    }
    let mut dialog = app.dialog().file().add_filter(
        filter.unwrap_or_else(|| "Audio".into()),
        &ACCEPTED_EXTENSIONS,
    );
    if let Some(title) = title {
        dialog = dialog.set_title(title);
    }
    let Some(picked) = dialog.blocking_pick_file() else {
        return Ok(None);
    };
    let source = picked.into_path().map_err(|_| Refusal::Unreadable.code())?;
    let (converted, name) = import(&source).map_err(|refusal| refusal.code().to_string())?;
    let duration_ms = converted.duration_ms().clamp(1, MAX_DURATION_MS);
    write_atomic(&stored_path(&app, &key)?, &encode_wav(&converted))?;
    let entry = AlertSoundFile { name, duration_ms };
    save_files(&app, &prefs, |files| {
        files.insert(key, entry);
    })
    .map(Some)
}

/// Mudo da barra do topo, ABA-24: grava so o interruptor geral. O botao nao
/// manda as preferencias inteiras, para nao desfazer uma troca que outra tela
/// acabou de gravar.
#[tauri::command(async)]
pub fn alert_sound_enabled(
    app: AppHandle,
    prefs: State<'_, PrefsState>,
    enabled: bool,
) -> Result<(), String> {
    prefs.update(|next| {
        next.alerts.sound = enabled;
        next.save(&app)
    })
}

/// Volta ao som do Cialai: apaga o arquivo guardado e tira a chave do mapa.
#[tauri::command(async)]
pub fn alert_sound_reset(
    app: AppHandle,
    prefs: State<'_, PrefsState>,
    key: String,
) -> Result<BTreeMap<String, AlertSoundFile>, String> {
    if !valid_key(&key) {
        return Err("key".into());
    }
    let path = stored_path(&app, &key)?;
    if path.exists() {
        fs::remove_file(&path).map_err(|error| error.to_string())?;
    }
    save_files(&app, &prefs, |files| {
        files.remove(&key);
    })
}

/// WAV guardado de `key`. So responde para chave presente no mapa; arquivo
/// sumido vem como `missing`, e a pagina toca o som do Cialai.
#[tauri::command(async)]
pub fn alert_sound_read(
    app: AppHandle,
    prefs: State<'_, PrefsState>,
    key: String,
) -> Result<tauri::ipc::Response, String> {
    if !valid_key(&key) || !prefs.get().alerts.files.contains_key(&key) {
        return Err("key".into());
    }
    fs::read(stored_path(&app, &key)?)
        .map(tauri::ipc::Response::new)
        .map_err(|_| "missing".into())
}

/// Chaves do mapa cujo arquivo sumiu da pasta de dados.
#[tauri::command(async)]
pub fn alert_sound_missing(app: AppHandle, prefs: State<'_, PrefsState>) -> Vec<String> {
    prefs
        .get()
        .alerts
        .files
        .keys()
        .filter(|key| {
            stored_path(&app, key)
                .map(|path| !path.is_file())
                .unwrap_or(true)
        })
        .cloned()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tone(rate: u32, seconds: f32, channels: u16, amplitude: f32) -> Vec<u8> {
        let frames = (rate as f32 * seconds) as usize;
        let mut samples = Vec::with_capacity(frames * channels as usize);
        for index in 0..frames {
            let value =
                (index as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin() * amplitude;
            for _ in 0..channels {
                samples.push((value * 32767.0) as i16);
            }
        }
        let data_len = samples.len() as u32 * 2;
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&(36 + data_len).to_le_bytes());
        bytes.extend_from_slice(b"WAVEfmt ");
        bytes.extend_from_slice(&16_u32.to_le_bytes());
        bytes.extend_from_slice(&1_u16.to_le_bytes());
        bytes.extend_from_slice(&channels.to_le_bytes());
        bytes.extend_from_slice(&rate.to_le_bytes());
        bytes.extend_from_slice(&(rate * 2 * u32::from(channels)).to_le_bytes());
        bytes.extend_from_slice(&(2 * channels).to_le_bytes());
        bytes.extend_from_slice(&16_u16.to_le_bytes());
        bytes.extend_from_slice(b"data");
        bytes.extend_from_slice(&data_len.to_le_bytes());
        for sample in samples {
            bytes.extend_from_slice(&sample.to_le_bytes());
        }
        bytes
    }

    fn peak(converted: &Converted) -> f32 {
        converted
            .samples
            .iter()
            .fold(0.0_f32, |peak, sample| peak.max(sample.abs()))
    }

    #[test]
    fn stereo_wav_becomes_mono_with_the_cialai_peak() {
        let converted = convert(tone(44_100, 1.5, 2, 0.9), "wav").unwrap();
        assert_eq!(converted.rate, 44_100);
        assert!((converted.duration_ms() as i64 - 1500).abs() <= 1);
        assert!(
            (peak(&converted) - TARGET_PEAK).abs() < 0.01,
            "{}",
            peak(&converted)
        );
        let quiet = convert(tone(22_050, 0.5, 1, 0.05), "wav").unwrap();
        assert!(
            (peak(&quiet) - TARGET_PEAK).abs() < 0.01,
            "o baixo sobe ao mesmo pico"
        );
    }

    /// Um arquivo curto de cada formato aceito, gerado com o ffmpeg: tom de
    /// 660 Hz. MP3, FLAC e Ogg Vorbis com 0,4 s em estereo a 22,05 kHz, e
    /// AIFF com 0,3 s em mono a 11,025 kHz.
    #[test]
    fn each_accepted_format_converts_to_wav() {
        let samples: [(&str, &[u8], u32); 4] = [
            (
                "mp3",
                include_bytes!("../tests/fixtures/alert-sounds/tom.mp3"),
                400,
            ),
            (
                "flac",
                include_bytes!("../tests/fixtures/alert-sounds/tom.flac"),
                400,
            ),
            (
                "ogg",
                include_bytes!("../tests/fixtures/alert-sounds/tom.ogg"),
                400,
            ),
            (
                "aiff",
                include_bytes!("../tests/fixtures/alert-sounds/tom.aiff"),
                300,
            ),
        ];
        for (extension, bytes, expected_ms) in samples {
            let converted = convert(bytes.to_vec(), extension)
                .unwrap_or_else(|refusal| panic!("{extension}: {refusal:?}"));
            let duration = converted.duration_ms();
            assert!(
                duration.abs_diff(expected_ms) <= 80,
                "{extension}: {duration} ms"
            );
            assert!(
                (peak(&converted) - TARGET_PEAK).abs() < 0.01,
                "{extension}: pico {}",
                peak(&converted)
            );
            let wav = encode_wav(&converted);
            assert!(
                convert(wav, "wav").is_ok(),
                "{extension}: o WAV gravado le de volta"
            );
        }
    }

    #[test]
    fn rates_above_48_khz_are_reduced() {
        let converted = convert(tone(96_000, 1.0, 1, 0.5), "wav").unwrap();
        assert_eq!(converted.rate, MAX_RATE);
        assert!((converted.duration_ms() as i64 - 1000).abs() <= 2);
        assert!((peak(&converted) - TARGET_PEAK).abs() < 0.02);
    }

    #[test]
    fn long_files_silence_and_unknown_formats_are_refused() {
        assert_eq!(
            convert(tone(8_000, 10.5, 1, 0.5), "wav").unwrap_err(),
            Refusal::TooLong
        );
        let edge = convert(tone(8_000, 10.0, 1, 0.5), "wav").unwrap();
        assert!(edge.duration_ms() <= MAX_DURATION_MS, "10 s cabe");
        assert_eq!(
            convert(tone(8_000, 1.0, 1, 0.0), "wav").unwrap_err(),
            Refusal::Silent
        );
        assert_eq!(
            convert(b"nao e audio".to_vec(), "wav").unwrap_err(),
            Refusal::Format
        );
        assert_eq!(
            convert(vec![0; (MAX_SOURCE_BYTES + 1) as usize], "wav").unwrap_err(),
            Refusal::TooBig
        );
        assert_eq!(
            accepted_extension(Path::new("/a/som.MP3")).as_deref(),
            Some("mp3")
        );
        assert_eq!(
            accepted_extension(Path::new("/a/som.aif")).as_deref(),
            Some("aif")
        );
        for refused in [
            "/a/som.m4a",
            "/a/som.aac",
            "/a/som.opus",
            "/a/video.mp4",
            "/a/sem",
        ] {
            assert_eq!(accepted_extension(Path::new(refused)), None, "{refused}");
        }
    }

    #[test]
    fn the_written_wav_is_16_bit_mono_and_reads_back() {
        let converted = convert(tone(32_000, 0.25, 2, 0.7), "wav").unwrap();
        let wav = encode_wav(&converted);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(u16::from_le_bytes([wav[22], wav[23]]), 1, "um canal");
        assert_eq!(u16::from_le_bytes([wav[34], wav[35]]), 16, "16 bits");
        assert_eq!(
            u32::from_le_bytes([wav[24], wav[25], wav[26], wav[27]]),
            32_000
        );
        let again = convert(wav, "wav").unwrap();
        assert_eq!(again.samples.len(), converted.samples.len());
    }

    #[test]
    fn import_checks_size_before_reading_and_keeps_the_name() {
        // O Windows recusa caractere de controle no nome do arquivo; a limpeza
        // do nome é conferida direto, e o arquivo usa um nome que todo sistema aceita.
        assert_eq!(
            clean_name("Sino do\u{7} estúdio.wav"),
            "Sino do estúdio.wav"
        );
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Sino do estúdio.wav");
        fs::write(&path, tone(16_000, 0.3, 1, 0.4)).unwrap();
        let (converted, name) = import(&path).unwrap();
        assert_eq!(name, "Sino do estúdio.wav");
        assert!(converted.duration_ms() >= 299);
        let other = dir.path().join("som.m4a");
        fs::write(&other, b"x").unwrap();
        assert_eq!(import(&other).unwrap_err(), Refusal::Format);
    }

    #[test]
    fn files_map_keeps_only_known_keys_and_sane_entries() {
        let files = clean_files(Some(&json!({
            "approval": {"name": "pede.mp3", "durationMs": 1200},
            "bell": {"name": "  ", "durationMs": 300},
            "error": {"name": "erro.wav", "durationMs": 99_999},
            "../../etc": {"name": "x.wav", "durationMs": 100},
            "notify": {"name": "aviso.ogg"}
        })));
        assert_eq!(files.len(), 1);
        assert_eq!(
            files["approval"],
            AlertSoundFile {
                name: "pede.mp3".into(),
                duration_ms: 1200
            }
        );
        assert!(clean_files(Some(&json!(["approval"]))).is_empty());
        assert!(clean_files(None).is_empty());
        assert!(ALERT_KEYS.iter().all(|key| valid_key(key)));
        assert!(!valid_key("finished") && !valid_key("") && !valid_key("approval/../x"));
    }
}
