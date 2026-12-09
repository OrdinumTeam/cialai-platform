# Cialai Broto para Android

App que transforma um aparelho Android num Broto, pela
[decisão 081](../../docs/produto/12-decisoes.md#081-broto-no-android-com-a-janela-do-desktop-e-alvo-28).

| Peça | Onde |
| --- | --- |
| Serviço | `cialai-broto serve` do `packages/tunnel-core`, compilado com CGO pelo NDK e empacotado como `libcialai_broto.so` |
| Processo | `BrotoService`, serviço em primeiro plano que roda o serviço Go como filho e o reabre se cair |
| Janela | A mesma de `apps/broto`, numa WebView, com `web/bridge.js` no lugar do Tauri |
| Ponte | `BrotoBridge` atende `broto_control`, `broto_clipboard_text` e `broto_service_install` |
| Boot | `BootReceiver` religa o Broto pareado depois de ligar o aparelho ou atualizar o app |

## Build

```sh
export ANDROID_HOME=/caminho/do/android/sdk
npm ci -w @cialai/broto
tools/broto/build-android.sh /caminho/da/pasta/de/saida
```

O script escolhe o NDK mais novo de `ANDROID_HOME/ndk` e o JDK 17, e aceita
`--version X.Y.Z`; sem ela usa a última tag `broto-v*`. Tudo o que ele gera vai
para a pasta de saída, inclusive o build do Gradle. `--release` assina com a
chave de `CIALAI_BROTO_ANDROID_KEYSTORE`, `CIALAI_BROTO_KEYSTORE_PASSWORD` e
`CIALAI_BROTO_KEY_ALIAS`.

## No aparelho

| Item | Valor |
| --- | --- |
| Estado | `files/state`, o mesmo formato do Broto do desktop |
| Pasta pessoal | `files/home`, com `files/home/bin` no início do `PATH` |
| Shell | `/system/bin/sh` |
| Registro | `files/logs/broto.log` |
| Nome no hospedeiro | O nome do aparelho nas configurações do Android |

Num APK de depuração, `adb shell run-as br.com.ordinum.cialai.broto` lê o
estado e o registro.
