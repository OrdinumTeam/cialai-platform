# Roadmap de execução

Oito fases, cada uma com tarefas numeradas, tamanho relativo, raia de paralelismo, dependências e critérios de aceite. Tamanhos: P até meio dia, M de um a dois dias, G de três a cinco dias. Raias A, B e C podem andar em paralelo dentro da fase depois de cumpridas as dependências. Cada tarefa cita o documento que a detalha.

## Estado em 13/09/2026

Estados refletem apenas o conteúdo integrado nesta linha. `Implementado` exige entrega local e verificação proporcional ao que está disponível. `Preparado` indica código, roteiro ou workflow presente com aceite externo, remoto ou físico ainda pendente. `Pendente` indica trabalho ausente nesta linha ou execução ainda não iniciada. O documento 13 contém a evidência detalhada.

### Fase 0

| Tarefa | Estado | Limite atual |
| --- | --- | --- |
| 0.1 | Implementado | Fundação e arquivos públicos existem |
| 0.2 | Pendente | O commit solicitado no Control depende do usuário |
| 0.3 | Implementado | `ci.yml` roda nos dois repositórios desde 14/09/2026 e ficou verde nos três sistemas no run `34813846975` do público |
| 0.4 | Preparado | Bindings e script existem sem aparelhos e medições |
| 0.5 | Pendente | Transições físicas não foram repetidas nos aparelhos |
| 0.6 | Implementado | Política e expiração passaram em Docker local |
| 0.7 | Pendente | WKWebView nativo não foi exercitado |
| 0.8 | Pendente | WebView Android com AAR não foi exercitado |
| 0.9 | Pendente | TestFlight externo não foi submetido |
| 0.10 | Pendente | Conjunto assinado dos três desktops não foi produzido |
| 0.11 | Pendente | Soak de 24 horas não foi executado |
| 0.12 | Preparado | Resultados existentes estão no documento 12; spikes restantes aguardam evidência |

### Fase 1

| Tarefa | Estado | Limite atual |
| --- | --- | --- |
| 1.1 | Implementado | Scaffold Tauri e duas entradas Vite aprovados |
| 1.2 | Implementado | Rust elegível extraído e testado no macOS |
| 1.3 | Implementado | Interface extraída e checks locais aprovados |
| 1.4 | Implementado | Plataforma, shell e caminhos portáveis integrados |
| 1.5 | Implementado | Página móvel empacotada como recurso |
| 1.6 | Implementado | Raízes e onboarding integrados |
| 1.7 | Implementado | Marca, ícones e regra ANSI integrados |
| 1.8 | Implementado | Preferências do produto integradas |
| 1.9 | Implementado | Pacote de protocolo, esquema e fixtures integrados |
| 1.10 | Implementado | Self test local aprovado no macOS |
| 1.11 | Implementado | Capturas macOS e móveis comparadas com dados fictícios |

### Fase 2

| Tarefa | Estado | Limite atual |
| --- | --- | --- |
| 2.1 | Implementado | Base Go, nó, estado, logs e RPC testados |
| 2.2 | Implementado | Cliente Headscale e interface administrativa testados |
| 2.3 | Implementado | QR, sessões, dispositivos e tokens testados |
| 2.4 | Implementado | Borda, estáticos, pareamento e autenticação testados |
| 2.5 | Implementado | Proxy em loopback e proteções testados |
| 2.6 | Implementado | Sidecar, doctor, versão, pai e trava testados |
| 2.7 | Implementado | Supervisor Rust e eventos testados localmente |
| 2.8 | Implementado | Ponte com segredo, dispositivo e revogação testada |
| 2.9 | Implementado | Assistente, QR, dispositivos e estados integrados na interface |
| 2.10 | Implementado | Receita Headscale e check local aprovados |
| 2.11 | Implementado | Integração Docker verde localmente e em `headscale-integration.yml` no privado e no público em 14/09/2026 |
| 2.12 | Implementado | Cinco sidecars compilados e verificados no `release.yml` da prévia `v0.1.0` em 14/09/2026 |

### Fase 3

| Tarefa | Estado | Limite atual |
| --- | --- | --- |
| 3.1 | Implementado | XCFramework e AAR gerados no Codemagic e no `mobile-artifacts.yml`, run `34811514866`, em 14/09/2026; anexo a uma release e aparelhos pendentes |
| 3.2 | Implementado | Wrapper Swift compilado e IPA assinado aceito pela Apple em 14/09/2026; iPhone pendente |
| 3.3 | Implementado | Casca Expo e estados passam em Node |
| 3.4 | Implementado | URL, saúde, shell e ganchos passam nos checks locais |
| 3.5 | Implementado | Info.plist conferido no IPA do build 1; criptografia isenta de documentação pela atualização da decisão 014 |
| 3.6 | Implementado | Página móvel reduzida e checks aprovados |
| 3.7 | Implementado | Cento e um casos em quinze suítes aprovados na validação final desta frente |
| 3.8 | Implementado | Build 1 da 0.1.0 processado e em teste interno no TestFlight desde 14/09/2026; TestFlight externo pendente |
| 3.9 | Preparado | Roteiro imprimível existe sem execução em iPhone |
| 3.10 | Pendente | Ensaio externo do App Review não ocorreu |

### Fase 4

| Tarefa | Estado | Limite atual |
| --- | --- | --- |
| 4.1 | Implementado | Wrapper Kotlin compilado com o AAR no Codemagic em 14/09/2026; aparelho pendente |
| 4.2 | Implementado | Configuração foi validada por prebuild e introspecção |
| 4.3 | Implementado | Voltar foi validado pelos checks Node |
| 4.4 | Preparado | Ciclo de vida existe sem suspensão em aparelho |
| 4.5 | Preparado | Política e Secure Store existem sem biometria e Keystore reais |
| 4.6 | Implementado | AAB e APK assinados pela chave de upload; AAB em rascunho na faixa interna desde 14/09/2026 |
| 4.7 | Preparado | Roteiro imprimível existe sem execução em Android |
| 4.8 | Pendente | Relatório do Play depende do AAB enviado |

### Fase 5

| Tarefa | Estado | Limite atual |
| --- | --- | --- |
| 5.1 | Implementado | Contrato e backends verificados no macOS, no Linux e na suíte Rust nativa do Windows na CI em 14/09/2026 |
| 5.2 | Implementado | Backend Linux verificado no Ubuntu 22.04 arm64 em contêiner |
| 5.3 | Implementado | Backend Windows testado na suíte Rust nativa do `windows-2022` em 14/09/2026, com memória por working set antes do Windows 11; em 24 e 25/09/2026 executado numa máquina virtual Windows 11 24H2 e num notebook real; medições numa máquina x64 física pendentes |
| 5.4 | Implementado | PTY verificado no macOS, no Linux e no ConPTY do `windows-2022`; desde 14/09/2026 o Rust responde a pergunta de cursor com que o ConPTY nasce; em 25/09/2026 o ConPTY com PowerShell rodou na máquina virtual Windows 11 com comandos, cores, `Ctrl+C`, histórico, Tab e 20000 linhas, e os relatos de foco `ESC[I` passaram a ser descartados |
| 5.5 | Preparado | Retomada verificada no macOS e Linux; sintaxe PowerShell e cmd testada no Windows da CI, sem retomada real de agente |
| 5.6 | Implementado | Observador verificado no macOS, no Linux e na suíte nativa do Windows na CI em 14/09/2026 |
| 5.7 | Implementado | Arquivos verificados no macOS, no Linux e na suíte nativa do Windows na CI em 14/09/2026; lixeira real do Windows sem teste manual |
| 5.8 | Preparado | Prévia testada no macOS e Linux; WebView2 não exercitado |
| 5.9 | Preparado | Descoberta testada no macOS e Linux; Chromium, WebView2 e LibreOffice reais pendentes fora do macOS |
| 5.10 | Preparado | Diagnóstico e hook testados no macOS e Linux; instalador PowerShell sem execução nativa |
| 5.11 | Preparado | Na main desde `d2678e7`: backends de janela, menu da toolbar e controles do Windows testados no macOS, no Linux em contêiner e por Clippy cruzado do Windows; animação X11 medida sob Xvfb; Windows nativo exercitado na máquina virtual em 25/09/2026, com mover, redimensionar pela moldura invisível, maximizar e restaurar, e o Mica sem avaliação por falta de GPU; Wayland não exercitado. Em 06/10/2026, os controles foram integrados à toolbar nos três sistemas, com cores tradicionais e tela cheia no Mac; em 15/10, a branch foi atualizada sobre a main 0.2.12, com oito cenários de navegador aprovados e prévia Linux/X11 visualizada. A verificação desta mudança está em `docs/evidence/barra-da-janela/README.md`, sem novo aceite nativo completo dos três sistemas |
| 5.12 | Implementado | Contrato único de atalhos testado e conferido no Dev Browser; exercitado no Windows 11 em 25/09/2026, onde `Ctrl Shift 0` fica reservado pelo sistema; sem execução nativa Linux |
| 5.13 | Implementado | Na main desde `d64207d` e `bfccb08`: casca, fontes, `.mac-switch` e JetBrains Mono conferidos em Chromium nos três sistemas, com a cascata de produção protegida; WebView2 137 real exercitado em 25/09/2026, com a JetBrains Mono no terminal só depois de tirar o hash do `style-src`; WebKitGTK real não exercitado |
| 5.14 | Implementado | Na main desde `b1a4efe`: Terminal, Dev Browser, Janela e caminhos por sistema em testes Rust nos três alvos e conferidos em Chromium nos três idiomas; troca do Mica ao salvar sem execução Windows |
| 5.15 | Implementado | Suíte Rust nativa verde no macOS, no Ubuntu e no `windows-2022` da CI em 14/09/2026; checks de navegador por Playwright no Ubuntu |
| 5.16 | Implementado | `ci.yml` verde nos três sistemas no run `34813846975` de 14/09/2026, com `check:text` e Playwright no Ubuntu; `release.yml` publicou as prévias `v0.1.0` e `v0.1.1` |
| 5.17 | Preparado | Instalador NSIS executado numa máquina virtual Windows 11 em 24 e 25/09/2026, com o 0.2.9 publicado e o 0.2.10 gerado no Mac; MSI e assinaturas não foram executados |
| 5.18 | Preparado | `nightly-e2e.yml` rodou no público em 14/09/2026, passou 8 de 8 no Ubuntu e foi desligado às 04:40 para conter minutos; no Windows a janela cresce, o explorador abre e o PowerShell responde, mas a página do WebView2 sem GPU fica lenta e deixa de responder ao WebDriver antes do fim do roteiro |
| 5.19 | Implementado | README e guia 14 registram preparo e evidência por plataforma |

### Fase 6

| Tarefa | Estado | Limite atual |
| --- | --- | --- |
| 6.1 | Preparado | Runner e imagem Ubuntu existem; testes Linux e Windows não rodaram |
| 6.2 | Preparado | Conversão real verificada no macOS; Linux e Windows pendentes |
| 6.3 | Pendente | Uso de plano não foi validado nos três sistemas |
| 6.4 | Implementado | Backend Win32 ligado no Windows desde 14/09/2026 e testado na suíte Rust nativa da CI; leitura pelo celular num Windows real pendente |
| 6.5 | Pendente | Arraste externo continua opcional e sem Linux ou Windows |
| 6.6 | Implementado | Desktop, terminais, página e app do celular, menu, diálogos e mensagens nativas do desktop e metadados nativos do app usam português do Brasil, inglês e espanhol neutro a partir de `@cialai/i18n`; `check:i18n` e `check:native-i18n` rodam no `npm test`; menu nativo, WebView2, WebKitGTK, aparelhos e textos de loja em espanhol não exercitados |
| 6.7 | Pendente | Tokens `--mac-*` permanecem por decisão |
| 6.8 | Implementado | Documentos 01 a 12 foram revistos com estado datado e check automático |

### Fase 7

| Tarefa | Estado | Limite atual |
| --- | --- | --- |
| 7.1 | Implementado | Chave gerada e `latest.json` assinado nas prévias `v0.1.0` e `v0.1.1`; a `v0.1.1` é a primeira atualização oferecida a quem instalou a anterior, sem instalação real conferida |
| 7.2 | Implementado | Documentação pública e modelos foram revistos |
| 7.3 | Preparado | Políticas, formulários propostos, textos e capturas planejadas existem sem publicação |
| 7.4 | Preparado | Notas e roteiros existem sem submissão às lojas |
| 7.5 | Preparado | Prévias `v0.1.0` e `v0.1.1` publicadas em 14/09/2026; seis gates da versão 1 pendentes |
| 7.6 | Pendente | Anúncio e página do projeto não foram produzidos |

### Frente de conectividade

| Frente | Estado | Limite atual |
| --- | --- | --- |
| CON | Preparado | Conectividade automática da prévia 0.2.0 pela decisão CON-D01, conduzida pelas tarefas CON do plano interno de conectividade. Identidade Ed25519, QUIC com TLS 1.3 mútuo, mapeamento de porta, STUN opcional, DNS-SD e serviço onion do Tor passam nas suítes automatizadas e em testes em processo contra a rede Tor real; o roteiro físico em `docs/testes/roteiro-conectividade.md` segue pendente em aparelhos reais e o modo Headscale fica inerte até CON-070 |
| BRO | Preparado | BRO-001 a BRO-013 com implementação e validação local em 28/10/2026; provas físicas e distribuição pendentes. Checklist e evidências em [Cialai Broto](../broto/08-roteiro.md), sem duplicar tarefas aqui. Continuação BRO-014 a BRO-022 em [IA no comando](../broto/09-ia-no-comando.md), com implementação local validada e aceite BRO-022 pendente. [BRO-023](../broto/09-ia-no-comando.md#bro-023-arquivos-com-os-poderes-da-conta) entregue no Broto 0.1.2 para Windows e Linux, com arquivos conforme os poderes da conta pela decisão 074; testes locais e nativos, assinaturas, instaladores e espelho público aprovados |
| ABA | Preparado | Vários terminais numa sessão, em abas, pela decisão 082, e som ao terminar fora da vista pela 084; implementado para a 0.8.0, com o que foi provado em cada sistema na ficha da [0.8.0](../releases/0.8.0.md); prova em aparelho físico pendente. Tarefas em [Frente de abas na sessão](#frente-de-abas-na-sessão) |
| QRL | Preparado | QR do pareamento e do Broto como link que abre o app ou leva à loja, pela decisão 083; implementado para a 0.8.0, com o link como padrão no computador; leitura pela câmera de um aparelho físico com o app 0.8.0 pendente. Tarefas em [Frente do QR como link](#frente-do-qr-como-link) |

As frentes paralelas alteram a ordem de autoria, mas não dispensam dependências de aceite. Em particular, a documentação e os materiais da Fase 7 podem estar preparados enquanto as Fases 5 e 6 e os testes externos continuam pendentes.

## Fase 0: fundação e spikes

Objetivo: monorepo pronto, toolchains fixadas, CI mínima nos três sistemas e as oito incertezas de rede resolvidas com critérios numéricos antes de qualquer código de produto.

| Tarefa | Tamanho | Depende | Documento |
| --- | --- | --- | --- |
| 0.1 Inicializar o repositório: `git init`, workspaces npm, `LICENSE` Apache 2.0, `NOTICE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.gitignore`, modelos de issue e PR, pacotes vazios com `package.json`, `Cargo.toml` e `go.mod` | M | | 09 |
| 0.2 Fora do monorepo: o usuário faz commit das oito mudanças pendentes no Control, para a origem da extração ser rastreável | P | | 02 |
| 0.3 `ci.yml` mínimo rodando nos três sistemas com os pacotes vazios | P | 0.1 | 10 |
| 0.4 Spike 1: `gomobile` com `tsnet` em iPhone e Android reais contra Headscale em Docker | G | 0.1 | 06 |
| 0.5 Spike 2: transições de rede e suspensão | M | 0.4 | 06 |
| 0.6 Spike 3: política e expiração no Headscale 0.29.3 com dois usuários | M | 0.1 | 06 |
| 0.7 Spike 4: WKWebView com proxy em loopback carregando o bundle do protótipo | M | 0.4 | 06 |
| 0.8 Spike 5: WebView do Android com o AAR e o plugin de segurança de rede | M | 0.4 | 06 |
| 0.9 Spike 6: ensaio do App Review por TestFlight externo com o texto final | M | 0.7 | 06 |
| 0.10 Spike 7: empacotamento com o sidecar nos três sistemas, assinatura e notarização | M | 0.1 | 06, 10 |
| 0.11 Spike 8: robustez do proxy com soak de 24 h | M | 0.7 | 06 |
| 0.12 Registrar em `12-decisoes.md` o resultado de cada spike e as consequências | P | 0.4 a 0.11 | 12 |

Aceite: CI verde nos três sistemas; cada spike com resultado registrado e, em caso de falha, a alternativa da tabela do documento 06 escolhida; orçamento dos certificados de assinatura aprovado.

## Fase 1: desktop macOS com paridade

Objetivo: o estúdio completo rodando no macOS a partir do monorepo, idêntico ao Control exceto pela marca, com todas as suítes herdadas verdes e sem Node, Python, reuniões, VPN e launcher.

| Tarefa | Tamanho | Depende | Raia | Documento |
| --- | --- | --- | --- | --- |
| 1.1 Scaffold de `apps/desktop`: `tauri.conf.json` com os arquivos por sistema, capabilities, ícones provisórios, `vite.config.js` com as entradas `index.html` e `mobile.html` | M | 0 | | 04 |
| 1.2 Mover o Rust sem `stack.rs`, `meetings/`, `vpn/`; renomear identificadores e textos; `prefs.rs` novo; ponte reduzida a `pty`; `commands.rs` sem os comandos removidos; suíte elegível sem falhas e ignores justificados no macOS | G | 1.1 | A | 02, 04 |
| 1.3 Mover o frontend para `packages/ui` conforme a tabela de extração; apagar `AppContext`, `lib/api.js`, `lib/query*.js`, `StackGate`, reuniões, views de negócio; `DesktopApp` e `main` novos; chaves `cialai_*` com migração; checks Node e de navegador verdes | G | 1.1 | B | 04 |
| 1.4 Módulo `platform/` com `PlatformInfo`, `ShellSpec`, `ShellFlavor`, `to_portable`, `default_lang`, `path_prefix`; `TerminalInfo.shellFlavor`; `lib/platform.js` | M | 1.2, 1.3 | | 04 |
| 1.5 Bundle da página do celular como recurso do Tauri, caminho exposto ao supervisor | P | 1.3 | B | 06 |
| 1.6 Preferência `projectRoots` substituindo `repos.rs`; `mobile_files::root` lendo a lista; onboarding com boas-vindas, pastas, shell e pronto | M | 1.4 | A | 04 |
| 1.7 Marca Cialai: `brand.css`, acento, gradiente da sidebar, splash, ícone, regra do azul no tema do terminal | M | 1.3 | C | 08 |
| 1.8 Preferências com Aparência, Terminal, Projetos e Dev Browser | P | 1.6 | C | 04 |
| 1.9 `packages/protocol` com `remote.js`, `native.js`, `sensitive.js`, esquema e fixtures | P | 1.3 | B | 07 |
| 1.10 `selftest-app.js` rodando por `tauri dev` com `?cialai_selftest=1` | P | 1.2, 1.3 | | 09 |
| 1.11 Capturas da demo em claro e escuro comparadas com o Control | P | 1.7 | | 08 |

Aceite: `cargo test` sem falhas e com cada ignore justificado, usando a contagem real registrada no handoff; `check-terminal-sync.mjs` com 17 casos; checks de navegador terminando em `PASS`; self test com todos os itens; capturas idênticas exceto pela marca; um usuário do Control abre o Cialai e não percebe diferença de comportamento.

## Fase 2: túnel e pareamento

Objetivo: o desktop entra num Headscale auto hospedado, mostra o QR, aceita pareamentos e serve a página do celular pela borda, com a ponte exigindo o segredo da borda.

Nota: desde a prévia 0.2.0 a conectividade automática da frente CON substituiu o Headscale no produto, sem servidor da pessoa, da Ordinum ou do projeto. As partes desta fase ligadas ao Headscale, como as tarefas 2.2, 2.10 e 2.11 e o assistente da 2.9, ficam como histórico; o restante evoluiu para o contrato v2 do documento 06, e o modo Headscale segue inerte até CON-070.

| Tarefa | Tamanho | Depende | Raia | Documento |
| --- | --- | --- | --- | --- |
| 2.1 `packages/tunnel-core`: layout, `internal/rpc`, `internal/node`, `internal/statedir`, `internal/logx` com redação | M | 0 | A | 06 |
| 2.2 `internal/headscale` e `internal/control` com `ControlAdmin` e `HeadscaleDirect`; testes contra servidor falso; caminhos conferidos no `/swagger` do 0.29.3 | M | 2.1 | A | 06 |
| 2.3 `internal/pairing`: codec do QR, sessões, registro `devices.json`, tokens e hashes | M | 2.1 | B | 06 |
| 2.4 `internal/edge`: estáticos com as regras de `mobile-site.js`, `/api/health`, `/pair`, autenticação por Bearer e `WhoIs`, proxy reverso com os cabeçalhos `X-Cialai-*`, limites | G | 2.2, 2.3 | A | 06 |
| 2.5 `internal/proxy`: loopback, nonce, cookie, `Origin`, Bearer, prazos, `X-Cialai-Token-Next` | M | 2.1 | B | 06 |
| 2.6 `cmd/cialai-tunnel` com `serve-stdio`, `doctor`, `version`, `--parent-pid`, trava | P | 2.4 | A | 06 |
| 2.7 Supervisor Rust em `tunnel/`, eventos `tunnel://*`, chave da API no `keyring`, segredo da borda por abertura | M | 1.2, 2.6 | | 04, 06 |
| 2.8 Ponte: `BridgeConfig { proxy_secret, dev_open }`, `device_id` na conexão, `welcome` estendido, fechamento por revogação, testes | P | 1.2 | | 07 |
| 2.9 Interface: assistente do Headscale no onboarding e nas preferências, diálogo Vincular celular com rotação de 90 s, tela Dispositivos, ponto de estado na sidebar e na toolbar | M | 2.7 | C | 04 |
| 2.10 `infra/headscale`: compose, `config.yaml`, `policy.json`, `bootstrap.sh`, README de 10 minutos | M | 0.6 | C | 06 |
| 2.11 Teste de integração em Docker e `headscale-integration.yml` | M | 2.4, 2.5, 2.10 | | 06, 10 |
| 2.12 Build do sidecar para os cinco triplos em `release.yml` e `externalBin` | P | 2.6 | | 10 |

Aceite: integração em Docker verde no CI; no macOS, o desktop registra no Headscale de teste, mostra o QR, um celular simulado pelo `testutil` pareia, a página carregada por `mobile.html` em loopback com `--dev-open-bridge` conecta com `auth: "device"`, a revogação fecha em menos de 1 s.

## Fase 3: iOS

Objetivo: o app iOS pareia pelo QR, abre a página pelo proxy e passa nos roteiros manuais, com build interno no TestFlight.

| Tarefa | Tamanho | Depende | Documento |
| --- | --- | --- | --- |
| 3.1 `mobile-artifacts.yml` e `tools/build-tunnel-mobile.sh` gerando o xcframework com SHA-256 | M | 2.6 | 10 |
| 3.2 Módulo Expo `cialai-tunnel` em Swift com a API do documento 05 e o podspec com `vendored_frameworks` | M | 3.1 | 05 |
| 3.3 Scaffold de `apps/mobile` a partir de `ios/app`: máquina de estados nova, `Pair`, confirmação, `Desktops`, `Shell`, `Offline`, `Ajustes`, loja de perfis, tokens no Secure Store | G | 3.2 | 05 |
| 3.4 `config/url.ts` aceitando a URL do proxy, `health.ts` com serviço `cialai`, `__CIALAI_SHELL__`, NetInfo e `AppState` chamando o módulo | P | 3.3 | 05 |
| 3.5 `app.config.ts`: bundle, câmera, rede local, Face ID, `usesNonExemptEncryption` conforme a decisão 014, proteção de dados, exclusão de backup | P | 3.3 | 05 |
| 3.6 Página do celular em `packages/ui/src/mobile` com só Terminais e o cabeçalho com nome do desktop e estado | P | 1.3 | 05 |
| 3.7 Jest: os 65 casos herdados mais QR, perfis, URL, saúde, transições | M | 3.3 | 05 |
| 3.8 `codemagic.yaml` com `ios-testflight` e `ios-archive`; app no App Store Connect e no Codemagic; integração `Cialai ASC API Key`; grupo `appstore_credentials` | M | 3.5 | 10 |
| 3.9 Roteiros manuais do documento 06 num iPhone real | M | 3.4, 2.9 | 06 |
| 3.10 Ensaio do App Review por TestFlight externo, se o spike 6 não tiver sido feito com o app final | P | 3.8 | 06 |

Aceite: todos os roteiros manuais aprovados no iPhone; build interno instalado pelo grupo Ordinum Team; ícone conferido por `check-app-icon.swift`.

## Fase 4: Android

| Tarefa | Tamanho | Depende | Documento |
| --- | --- | --- | --- |
| 4.1 Módulo Kotlin do `cialai-tunnel` consumindo o `.aar`; `mobile-artifacts.yml` gerando o AAR | M | 3.2 | 05 |
| 4.2 Plugin de configuração do `network_security_config.xml` só para `127.0.0.1`; `expo-build-properties` com `targetSdk` 36; `softwareKeyboardLayoutMode resize`; `allowBackup` desligado; permissões `CAMERA`, `USE_BIOMETRIC` | P | 4.1 | 05 |
| 4.3 Botão voltar por `BackHandler` e mensagem `navigate-back` na página | P | 3.6 | 05 |
| 4.4 Ciclo de segundo plano: 2 minutos e `Stop`, `StartProfile` e `OpenDesktop` ao voltar com tela de reconexão | P | 4.1 | 05 |
| 4.5 Biometria e Secure Store conferidos no Android | P | 4.1 | 05 |
| 4.6 `android-play` no `codemagic.yaml`, app no Play, conta de serviço, grupos `android_credentials` e `google_play`, faixa interna | M | 4.2 | 10 |
| 4.7 Roteiros manuais num Android real | M | 4.4 | 06 |
| 4.8 Relatório de pré-lançamento do Play sem aviso de texto claro além do loopback | P | 4.6 | 05 |

Aceite: roteiros aprovados no Android; build na faixa interna; relatório limpo.

## Fase 5: Linux e Windows

Objetivo: o desktop com paridade de comportamento nos dois sistemas, com as diferenças documentadas, testes por sistema e instaladores. Caminho crítico: 5.1, depois 5.2 e 5.3 em raias, depois 5.15, 5.16 e 5.17.

| Tarefa | Tamanho | Depende | Raia | Documento |
| --- | --- | --- | --- | --- |
| 5.1 `procs/` dividido com a trait `ProcSource` e `FakeProcs` testando `metrics` | M | 1.4 | | 04 |
| 5.2 `procs/linux.rs` sobre `sysinfo` com filhos, parado e arquivos abertos por `/proc` | M | 5.1 | A | 04 |
| 5.3 `procs/windows.rs` sobre `sysinfo`, `platform/win_job.rs`, heurística de primeiro plano | G | 5.1 | B | 04 |
| 5.4 `pty/` extraído: shell por sistema, kill em dois passos no Windows, testes com `TestShell` | M | 1.4 | A e B | 04 |
| 5.5 `resume.rs` por sabor de shell e reserva do Codex por cwd e mtime; `files.js::shellQuote(flavor)` | M | 1.4 | A | 04 |
| 5.6 `watch/` com backend `notify` e o coalescedor compartilhado | M | 1.2 | A | 04 |
| 5.7 `files.rs`: `trash`, tabela de sujeira, barras normais, links só Unix | P | 1.4 | A | 04 |
| 5.8 `preview.rs` com a forma do Windows, `native.js::previewUrl`, `dunce` | P | 1.4 | B | 04 |
| 5.9 `browser.rs` e `office.rs`: tabelas de descoberta, instalador por sistema, `CREATE_NO_WINDOW`, `allowed_origin` | M | 1.4 | B | 04 |
| 5.10 `diagnostics.rs` por sistema, `mobile_files` sob `cfg(unix)`, hook da linha de estado em `.sh` e `.ps1` | P | 1.4 | A | 04 |
| 5.11 Janela: arquivos de configuração por sistema, `window/windows.rs` com `SetWindowPos` e Mica, `window/generic.rs` para X11 e Wayland, controles próprios na toolbar dos três sistemas, bordas de redimensionamento no Linux, guarda do Escape só no macOS | M | 1.3 | C | 04 |
| 5.12 `lib/keys.js` e reescrita dos atalhos no Workbench, painéis, paleta e toolbar; instalador de atalhos no DOM fora do macOS; Ctrl Shift C e V | M | 1.3 | C | 04 |
| 5.13 CSS: `shell.css` e `platform.css`, fontes por sistema, `.mac-switch`, JetBrains Mono empacotada | M | 1.3 | C | 04, 08 |
| 5.14 Preferências com Terminal por sistema e Janela no Windows | P | 1.8, 5.11 | C | 04 |
| 5.15 Testes: `TestShell` e `TestChild`, variantes por sistema, `tools/browser/run-browser-checks.mjs` por Playwright | M | 5.2 a 5.9 | | 09 |
| 5.16 `ci.yml` com a matriz completa, artefatos, `release.yml` com `tauri-action` | M | 5.15 | | 10 |
| 5.17 Assinatura Developer ID e notarização, Authenticode, deb, rpm e AppImage em Ubuntu 22.04 | M | 5.16, 0.10 | | 10 |
| 5.18 `selftest-app.js` por `tauri-driver` no Linux e no Windows em `nightly-e2e.yml` | M | 5.15 | | 09 |
| 5.19 Documento de diferenças por plataforma, README por sistema | P | 5.15 | | 04 |

Aceite: `cargo test` verde nos três sistemas; self test verde nos três; instalação limpa até celular pareado em cada sistema em até 3 minutos; matriz manual de IME com fcitx5, ibus e IME do Windows registrada.

## Fase 6: estúdio completo em todas as plataformas

| Tarefa | Tamanho | Depende | Documento |
| --- | --- | --- | --- |
| 6.1 Dev Browser validado no Linux e no Windows, incluindo a instalação automática do Chromium | M | 5.9 | 04 |
| 6.2 Prévias de Office com LibreOffice nos três sistemas | P | 5.9 | 04 |
| 6.3 Uso do plano dos agentes nos três sistemas com o hook instalado por `.sh` e `.ps1` | M | 5.10 | 04 |
| 6.4 `mobile_files` no Windows com `FILE_FLAG_OPEN_REPARSE_POINT` | M | 5.3 | 04 |
| 6.5 Arraste para fora no Windows por OLE `DoDragDrop` com `CF_HDROP` e no Linux por `gtk_drag_begin`; opcional | G | 5.11 | 04 |
| 6.6 Interface em três idiomas: português do Brasil como padrão e fallback, inglês e espanhol neutro | M | 1.3 | 08 |
| 6.7 Renomear `--mac-*` para `--ui-*`; opcional | P | 5.13 | 04 |
| 6.8 Documentos desta pasta reescritos como documentação viva do que existe | P | tudo | 09 |

Aceite: os cinco estados da demo, editor, explorador, Git, prévias, Dev Browser e uso do plano conferidos nos três sistemas; celular acompanhando cada um.

## Fase 7: lançamento

| Tarefa | Tamanho | Depende | Documento |
| --- | --- | --- | --- |
| 7.1 `tauri-plugin-updater` com chave própria e `latest.json` nas releases | M | 5.17 | 10 |
| 7.2 README público em inglês com capturas, CONTRIBUTING, SECURITY, modelos | M | 6.8 | 09 |
| 7.3 Política de privacidade publicada, questionário da App Store, Data safety, capturas por tamanho, textos em inglês e português | M | 3, 4 | 10 |
| 7.4 Submissão à App Store com notas de revisão, desktop de demonstração e vídeo; Play em produção | M | 7.3 | 10 |
| 7.5 Release `v1.0.0` do desktop pelos seis instaladores, sidecars e artefatos móveis | M | 7.1 | 10 |
| 7.6 Anúncio e página do projeto; opcional | P | 7.5 | |

Aceite: lista de verificação de release do documento 10 cumprida; os critérios de sucesso do documento 01 medidos e registrados.

## Frente de abas na sessão

Objetivo: cada sessão é uma pasta com um ou mais terminais em abas, pelas decisões 082 e 084. Alvo: a próxima versão depois da 0.7.3, prevista como 0.8.0. A especificação de execução é o [documento 18](../arquitetura/18-abas-som-e-qr-como-link.md), com modelo, migração, atalhos, orçamentos e testes. O protótipo interno em `_INTERNO_ORDINUM/prototipos/abas-na-sessao` é a referência visual.

| Tarefa | Tamanho | Depende | Documento |
| --- | --- | --- | --- |
| ABA-1 Frase do documento 01 atualizada para sessão como pasta com um ou mais terminais | P | | 12, decisão 082 |
| ABA-2 Modelo em `runtime.js`: sessão com lista de terminais e tag por terminal; armazenamento na versão 3 com migração da 2, mantendo o id antigo como tag | G | ABA-1 | 12, decisão 082 |
| ABA-3 Rust: id da sessão no `TerminalPresentation`; adoção de PTY e métricas por terminal | M | ABA-2 | 12, decisão 082 |
| ABA-4 Faixa de abas em `WorkArea.jsx`: menu de mais, arrastar, renomear, fechar com confirmação, reabrir com retomada | G | ABA-2 | 12, decisão 082 |
| ABA-5 Card com chips e estado mais urgente em `SessionCard.jsx` | M | ABA-2 | 12, decisão 082 |
| ABA-6 Atalhos pela tabela do documento 18, sem tomar ⌘N, ⌘1 a ⌘9 nem ⇧⌘[ e ⇧⌘], com o esquema Ctrl Shift no Windows e no Linux e prova de ⌃Tab nos três webviews | P | ABA-4 | 18; 12, decisões 019 e 082 |
| ABA-7 Página do celular: chips no card, abas em pílulas, deslizar para trocar e segurar para o menu da aba | M | ABA-3 | 12, decisão 082 |
| ABA-8 Casca nativa: retrato `DashboardSession`, Início, Projetos e avisos com vários terminais por sessão | M | ABA-7 | 12, decisão 082 |
| ABA-9 Broto: sufixo `:ia` e terminais do Broto no modelo novo | P | ABA-3 | 12, decisão 082 |
| ABA-10 Som ao terminar fora da vista no computador e na página do celular, com a seção Avisos em Preferências e a correção de vista na lista do celular | P | | 18; 12, decisão 084 |
| ABA-11 Som no aviso nativo do celular em segundo plano, com preferência na casca e prova em iPhone e Android | P | ABA-8 | 18; 12, decisão 084 |
| ABA-12 Medição na cópia isolada com 9 e com 36 terminais, antes de ABA-2 e depois de ABA-9, contra os orçamentos do documento 18 | M | | 18 |
| ABA-13 Faixa de abas sempre visível na sessão local, mesmo com um terminal só, com o botão de mais ao lado da aba única; alvo 0.8.1 | P | ABA-4 | 18; 12, decisão 082 |
| ABA-14 Som em mais quatro acontecimentos, desligados por padrão: agente começou a trabalhar, sino do terminal, aviso do programa por OSC e terminal desconectado; alvo 0.8.1 | P | ABA-10, ABA-16 | 18; 12, decisão 084 |
| ABA-15 Som próprio por acontecimento: som do Cialai ou arquivo de áudio de até 10 s, convertido para WAV pelo Rust e guardado na pasta de dados do app; alvo 0.8.1 | M | ABA-14, ABA-16 | 18; 12, decisão 084 |
| ABA-16 AppImage do Linux com os plugins de áudio do GStreamer, pelo PR 5, para o som não fechar o app; alvo 0.8.1 | P | | 18; 14 |
| ABA-17 Estado do chip, da aba e da pílula pela forma e pelo movimento, sempre na cor da sessão: arco correndo pela borda do chip ao trabalhar, exclamação ao pedir ação, check ao entregar e x no erro, as três paradas; alvo 0.8.1 | M | ABA-5 | 18; 12, decisão 082 |
| ABA-18 Lido de verdade: o terminal só conta como visto com tecla, clique ou toque na janela nos últimos 180 s; alvo 0.8.1 | P | ABA-10 | 18; 12, decisão 084 |
| ABA-19 Paleta do ⌘K com as sessões na ordem de urgência quando a busca está vazia; alvo 0.8.1 | P | ABA-5 | 18; 12, decisão 082 |
| ABA-20 Computador acordado enquanto um agente trabalha num terminal local, com opção em Preferências; alvo 0.8.1 | P | | 18; 12, decisão 085 |
| ABA-21 Preferências num modal maior, com as opções separadas em seis abas; alvo 0.8.1 | M | | 18 |
| ABA-22 Percentual de uso do plano da IA em cada aba com agente, o mesmo número do card; alvo 0.8.1 | P | ABA-13 | 18 |
| ABA-23 Trabalho do agente em segundo plano conta como trabalhando: shell, subagente ou comando que segue rodando depois de o turno fechar mantém o arco, segura a vigília e adia o entregou; alvo 0.9.0 | M | ABA-17, ABA-20 | 18; 12, decisão 086 |
| ABA-24 Botão de mudo na barra do topo, ao lado do botão de tema, que liga e desliga o som de todos os avisos do computador; alvo 0.9.0 | P | ABA-14 | 18; 12, decisão 084 |
| SEG-1 Aviso no app quando o executável do túnel some ou é barrado pelo antivírus, com os passos para resolver e uma linha só no registro; alvo 0.9.0 | P | | 12, decisão 087 |
| SEG-2 Nome, empresa e versão nos executáveis Go do Windows; alvo 0.9.0 | P | | 12, decisão 087 |
| SEG-3 Assinatura do Windows pela SignPath Foundation: inscrição, política de assinatura no site e integração com o `release.yml` | M | | 12, decisão 088 |
| SEG-4 Pedido de revisão à Microsoft da detecção `Trojan:Win32/Cloxer` no `cialai-tunnel.exe` da 0.8.1 | P | | 12, decisão 087 |

Aceite: a tarefa ABA-2 termina sem diferença visível e com a suíte atual inteira passando; sessões antigas abrem iguais depois da atualização, com histórico e retomada; o histórico da segunda aba sobrevive a fechar e abrir o app; duas abas na mesma pasta retomam cada uma o seu agente depois de fechar e abrir o app; card, abas, sino e avisos apontam o mesmo terminal mais urgente; o chip abre o terminal certo no Mac e no celular; o som toca só fora da vista e some quando desligado; testes cobrem a migração, a ordem de urgência e a regra de vista; a medição de ABA-12 fica dentro dos orçamentos do documento 18, com o app parado igual à 0.7.3.

Nota em 21/12/2026: a ABA-13 fica para a 0.8.1 e ainda não foi implementada. O dono do produto pediu depois de usar a 0.8.0: com um terminal só a faixa fica escondida, e a primeira aba nova só se abre por ⌘T ou pelo menu. Hoje `showTabStrip`, em `packages/ui/src/terminals/terminal-tabs.js`, mostra a faixa com mais de um terminal ou com o menu do mais aberto.

Aceite da ABA-13: toda sessão local abre com a faixa, a aba única e o botão de mais; o card com um terminal e a tela do celular ficam iguais aos da 0.8.0; a sessão de um Broto segue sem faixa, porque tem um terminal só e não abre aba; fechar a aba única fecha a sessão com a confirmação de hoje; quem atualiza da 0.8.0 abre cada sessão com o histórico inteiro e no fim, mesmo com o terminal uma faixa mais baixo, e cada terminal recebe no máximo um redimensionamento; `terminal-tabs.test.cjs` e os cenários de navegador que esperam sessão sem faixa são atualizados antes de qualquer CI; a comparação de desempenho fica dentro do teto; a homologação passa pelos cinco sistemas.

Nota em 21/12/2026: a ABA-14 e a ABA-15 ficam para a 0.8.1 e ainda não foram implementadas. O dono do produto pediu, depois de usar a 0.8.0, mais acontecimentos com som e a escolha do som de cada um. Hoje `ALERT_KINDS`, em `packages/ui/src/terminals/alert-decision.js`, tem três acontecimentos, `signalAttention`, em `runtime.js`, deixa sino e OSC só no card, e os três sons são tons fixos de `ALERT_SOUNDS`, em `alert-sound.js`.

Aceite da ABA-14: os quatro acontecimentos nascem desligados no computador, para quem instala e para quem atualiza da 0.8.0, e não tocam na página do celular; as preferências dos três atuais não mudam na atualização; cada um toca o som próprio só fora da vista; queda de conexão que volta em menos de 5 s não toca, e a queda de todos os terminais de uma vez toca um som só; num terminal com agente, sino ou aviso do programa que chega junto de aprovação, entregue ou erro deixa tocar só esse; nada toca na abertura do app nem na restauração; com os quatro desligados o app soa igual ao da 0.8.0; no AppImage do Linux cada som toca sem fechar o app; o som é provado no Windows, onde a homologação da 0.8.0 não registra essa prova; `terminal-alert-decision.test.cjs`, `terminal-alert-sound.test.cjs`, `check-preferences.mjs` e os testes de `prefs.rs` cobrem os sete acontecimentos antes de qualquer CI.

Aceite da ABA-15: cada um dos sete acontecimentos toca o som do Cialai ou o arquivo escolhido, e o botão de ouvir toca o que está escolhido; arquivo com mais de 10 s, com mais de 10 MB ou em formato fora da lista é recusado com aviso, e a escolha anterior fica; o arquivo aceito toca depois de fechar e abrir o app; arquivo apagado ou ilegível toca o som do Cialai, sem erro na tela, e Preferências avisa; voltar ao som do Cialai apaga o arquivo guardado; o som comprido para quando a pessoa chega ao terminal; o app parado gasta o mesmo que na 0.8.0, dentro do teto da comparação de desempenho; a tabela de formatos do documento 18 é provada com um arquivo de cada formato no macOS, no Windows e no Linux, pelo AppImage e pelo deb; a homologação passa pelos cinco sistemas.

Nota em 21/12/2026 sobre a ABA-16: é o PR 5, de Jorge Francisco da Silva, aberto e ainda não integrado. Pelo relato dele, o AppImage da 0.8.0 fecha ao tocar um som no Arch e no Ubuntu 24.04 ou mais novo, porque o GStreamer embutido não acha plugin nenhum e o `WebKitWebProcess` aborta sem o `autoaudiosink`. O PR embute 14 plugins de áudio e aponta o GStreamer só para eles. A validação é do autor, num Arch Linux; os workflows não rodaram, porque só o dono dispara. A ABA-14 e a ABA-15 dependem dela no Linux, e é por ela que a conversão do som próprio fica no Rust: o webview do AppImage corrigido só lê WAV.

Aceite da ABA-16: o PR 5 entra na `main` pelo dono; `appimage-smoke.yml`, em Ubuntu 24.04 e Arch, e `ci.yml` passam, disparados uma vez depois da suíte local; o AppImage completo, aberto em Arch e em Ubuntu 24.04 ou mais novo, toca o aviso de um terminal fora da vista com o app em segundo plano, sem fechar e sem `autoaudiosink not found` no log; um terminal aberto nesse AppImage não herda as variáveis do GStreamer; fica conferido se o deb e o rpm caem num sistema sem os plugins de áudio.

Nota em 21/12/2026 sobre a ABA-17: o dono do produto pediu depois de usar a 0.8.0 com várias abas. Hoje `STATE_MARKS`, em `packages/ui/src/terminals/terminal-tabs.js`, dá a cada estado uma bolinha de 9 px e muda a cor dela. O trabalhando usa a cor da sessão e cresce 6%, o que não se vê, e numa sessão verde fica igual ao verde do entregou. Ainda não implementada. As marcas foram escolhidas por ele no mesmo dia, sobre o protótipo em `_INTERNO_ORDINUM/prototipos/chips-estado`.

Aceite da ABA-17: nenhum estado troca a cor, que é sempre a da sessão; o trabalhando mostra o arco correndo pela borda do chip, sem bolinha; o pedindo ação mostra uma exclamação, o entregou mostra um check e o erro mostra um x, os três parados; numa sessão verde e numa vermelha os cinco estados se distinguem sem depender da cor; chip do card, aba da faixa e pílula do celular mostram o mesmo desenho para o mesmo estado; com movimento reduzido os estados seguem diferentes e nada se mexe; a comparação de desempenho fica dentro do teto com agentes trabalhando; a homologação passa pelos cinco sistemas.

## Frente do QR como link

Objetivo: ler o QR do pareamento com a câmera do celular abre o app do Cialai, ou leva à loja quando ele não está instalado, pela decisão 083. Alvo: a mesma versão 0.8.0, com o desktop abrindo no link desde ela. A especificação de execução é a parte 3 do [documento 18](../arquitetura/18-abas-som-e-qr-como-link.md).

| Tarefa | Tamanho | Depende | Documento |
| --- | --- | --- | --- |
| QRL-1 Site: páginas `/p` e `/b` em três idiomas com envio à loja pelo sistema, sem Google Analytics nem terceiros, os arquivos `apple-app-site-association` e `assetlinks.json`, páginas de erro sem fragmento e conferência depois de publicar | M | | 18; 12, decisão 083 |
| QRL-2 App: domínio associado no iOS, filtro de intent com `autoVerify` no Android, leitura do payload no fragmento e entrada no pareamento; leitor interno aceitando texto e link | M | QRL-1 | 12, decisão 083 |
| QRL-3 Versão do app com QRL-2 publicada nas duas lojas | P | QRL-2 | 10 |
| QRL-4 Desktop gerando o QR como link, com a opção de mostrar o formato antigo para app que não reconhece | P | | 18; 12, decisão 083 |
| QRL-5 QR `CIALAIQ1.` do Broto como link no caminho `/b`; feito no código em 20/12/2026, com a saída para o app antigo, e distribuído com a próxima release do Broto | P | QRL-4 | 18; 12, decisão 083 |
| QRL-6 Prova com a câmera do iPhone e do Android, com e sem o app instalado, incluindo Android 11 e app antigo diante do QR novo | P | QRL-4 | 18; 12, decisão 083 |
| QRL-7 `SECURITY.md` e documentos 05, 06 e 07 com a superfície do link e o site na base de confiança | P | QRL-2 | 18 |

Nota em 20/12/2026: a QRL-4 deixou de esperar a QRL-3. O desktop abre no QR em link já na 0.8.0, porque a câmera do iPhone, diante do QR de texto, oferece buscar o código inteiro no Google. Para o app 0.7 ou mais antigo, o diálogo oferece Meu app não reconhece este QR, que volta ao texto puro. Decisão 083.

Aceite: a câmera nativa do iPhone e do Android abre o app e o pareamento termina; sem o app, a página leva à loja certa; uma captura de rede na página do link mostra que nenhuma requisição leva o payload; o link nunca pareia sem a tela de confirmação; o QR antigo em texto continua sendo lido pelo app.

Nota em 21/12/2026 sobre ABA-18, ABA-19 e ABA-20: as três vêm do levantamento interno de ideias de outro produto, escolhidas pelo dono do produto por serem pequenas e não pedirem release nas lojas. Ainda não implementadas. Hoje `isViewed` aceita a janela em foco mesmo com a pessoa longe, a paleta lista as sessões na ordem da lateral e a vigília de `tunnel/awake.rs` só existe com celular conectado.

Aceite da ABA-18: com a janela do Cialai em foco e 181 s sem tecla, clique ou toque, um turno que termina toca o som, marca o card e chega ao celular como não visto; com 179 s, nada disso acontece; a primeira tecla depois da ausência limpa a marca do terminal da tela, sem som; nada muda para quem está em outra janela ou em outra aba.

Aceite da ABA-19: com a busca vazia, a paleta mostra as sessões na ordem de urgência dos chips; a lista não se mexe com a paleta aberta; com texto na busca o resultado é o de hoje.

Aceite da ABA-20: com a opção ligada e um turno ocupado num terminal local, o computador não dorme por inatividade, e a tela pode apagar; turno em espera de aprovação não segura a máquina; a vigília solta em até 30 s depois do fim do turno e ao fechar o app; terminal sem saída por 30 minutos deixa de contar; com a opção desligada nenhuma assertiva é criada; a assertiva aparece no `pmset -g assertions` do macOS, no `powercfg /requests` do Windows e nos inibidores do Linux.

Nota em 21/12/2026 sobre a ABA-21: o dono do produto pediu um modal maior, com as opções separadas por abas. Hoje `packages/ui/src/desktop/Preferences.jsx` mostra onze seções numa folha só, de largura média. Ainda não implementada. Convém entrar antes da ABA-14 e da ABA-15, que aumentam a seção Avisos, para elas já desenharem na aba nova.

Aceite da ABA-21: Preferências abre num modal maior, com seis abas, e cada opção de hoje está numa delas; nenhuma opção muda de nome, de valor nem de lugar no `preferences.json`; trocar de aba não perde o que foi mexido, e Salvar alterações grava tudo; os atalhos de seção abrem na aba certa; o modal não muda de tamanho ao trocar de aba e cabe em janela pequena; as abas funcionam pelo teclado; os três idiomas têm os nomes das abas; `check-preferences.mjs` e os cenários de navegador passam antes de qualquer CI; a homologação passa pelo macOS, pelo Windows e pelo Linux.

Nota em 21/12/2026 sobre a ABA-22: o dono do produto pediu, olhando a faixa com três agentes, o percentual de uso da IA em cada aba. A aba mostra o mesmo número do card, sem leitura nova.

Aceite da ABA-22: cada aba com agente rodando mostra o percentual da janela principal do plano, igual ao do card; aba sem agente ou sem leitura não mostra número; leitura velha aparece apagada; o nome lido pelo leitor de tela inclui o uso; a aba só redesenha quando o inteiro muda.

Estado em 21/12/2026: ABA-13 a ABA-22 entraram na 0.8.1, com a ABA-16 pelo PR 5. A homologação no macOS, no Linux e no Windows está na [página da release](../releases/0.8.1.md#homologação). Seguem sem prova: o som ouvido no Windows, o diálogo de escolher arquivo, o repouso com agente trabalhando no Windows e no Linux, o CPU do card contra o monitor do sistema e os apps do celular com a página nova.

Nota em 21/12/2026 sobre a ABA-23: o dono do produto pediu depois de usar a 0.8.1, com um Claude Code que fechou o turno e deixou uma transcrição de 77 minutos rodando em segundo plano. O card mostrava entregou. A regra é que tudo que o agente deixa rodando em segundo plano vale como trabalhando. Ainda não implementada. A especificação está no documento 18, na seção do trabalho em segundo plano.

Aceite da ABA-23: com o turno fechado e um shell do agente rodando em segundo plano, o chip, a aba e a pílula do celular mostram o arco, sem check e sem som de entregue; quando o shell termina e o turno segue fechado, aparecem o check e o som de entregue uma vez; o som de começou a trabalhar não toca de novo no fechamento do turno nem quando o agente volta a trabalhar ao fim do segundo plano; o mesmo vale para um subagente em segundo plano do Claude Code e para um comando em segundo plano do Codex; um pedido de aprovação com segundo plano vivo mostra a exclamação; os servidores MCP abertos com a sessão não contam; um servidor deixado pelo agente sem uso para de contar pela regra escolhida; a vigília segura com segundo plano vivo e solta em até 30 s depois dele, provada com `pmset`, `powercfg /requests` e os inibidores do Linux; a casca nativa do celular mostra trabalhando sem release nas lojas; homologação no macOS, no Linux e no Windows.

Nota em 21/12/2026 sobre a ABA-24: o dono do produto pediu um botão de mudo ao lado do botão de modo claro e escuro, para decidir num clique se há som ou não. O botão usa o interruptor Som que já existe em Preferências › Avisos, `alerts.sound`, sem preferência nova. Ainda não implementado.

Aceite da ABA-24: o botão aparece na barra do topo, ao lado do botão de tema, com alto-falante quando há som e alto-falante cortado no mudo; um clique muda `alerts.sound` e o interruptor Som de Preferências › Avisos acompanha na hora, nos dois sentidos; as escolhas de cada aviso, o volume e os arquivos próprios continuam iguais depois de silenciar e religar; silenciar corta um som que esteja tocando; com o mudo, chips, card e sino seguem mostrando o estado; o mudo sobrevive a fechar e abrir o app; o leitor de tela anuncia o nome e se está ligado; a varredura de texto passa; conferido no macOS, no Linux e no Windows.

## Correções previstas para a 0.8.1

Objetivo: fechar na 0.8.1 os defeitos conhecidos da 0.8.0 que cabem numa versão de correção do computador e da página, sem release nas lojas. As quatro primeiras partem das pendências conhecidas de `docs/releases/0.8.0.md`, conferidas em 21/12/2026, quando o repositório não tinha issue aberta. A quinta veio do uso do dono do produto. Nada aqui foi implementado. A correção do AppImage que fecha ao tocar som é a ABA-16, na frente de abas.

| Tarefa | Tamanho | Depende | Documento |
| --- | --- | --- | --- |
| COR-1 Reiniciar terminal pede confirmação no computador, como fechar já pede | P | | 04 |
| COR-2 Histórico curto restaurado pela segunda vez, depois de o shell da aba ter sido reaberto, abre no fim, e não com a tela quase vazia | M | | 18 |
| COR-3 No Linux, voltar a uma sessão pelo card deixa de mandar dois redimensionamentos ao shell | M | | 18 |
| COR-4 Depois de cancelar a autorização de um nome novo, a página do celular volta ao nome anterior sem recarregar | P | | 05 |
| COR-5 CPU do card em relação à máquina inteira, de 0 a 100%, e CPU e memória de cada aba na dica do card | M | | 18 |

O que se sabe de cada uma:

| Tarefa | Estado do defeito |
| --- | --- |
| COR-1 | Conferido no código em 21/12/2026: o menu do terminal em `Workbench.jsx` chama o reinício direto. No celular o reinício já passa por um botão de confirmação |
| COR-2 | A primeira restauração abre certa. A causa está no diário, que grava a volta do shell do mesmo jeito desde a 0.7.3 |
| COR-3 | Medido num Ubuntu emulado, com a mesma medida no fim. A espera que resolveu no Mac e no Windows não bastou ali, e a causa segue em aberto. Já era assim na 0.7.3. A ABA-13 depende dela no Linux, porque o aceite da ABA-13 conta redimensionamentos |
| COR-4 | O computador fica com o nome certo. Só a página do celular mostra o nome recusado |
| COR-5 | Pedido do dono do produto em 21/12/2026, com um card mostrando CPU 449%. Conferido no código: o Rust mede o CPU como porcentagem de um núcleo e o card soma as abas, então num Mac de 10 núcleos o teto é 1000%. A conta está certa e a leitura engana. A memória já usa a medida certa de cada sistema; falta só a prova contra o monitor do sistema |

Aceite: cada correção ganha um teste que falha antes e passa depois; reiniciar um terminal com agente trabalhando pede confirmação e cancelar não mexe no shell; o histórico curto abre no fim na segunda e na terceira restauração; no Linux, voltar a uma sessão pelo card manda no máximo um redimensionamento, medido no mesmo Ubuntu da 0.8.0; a página do celular mostra o nome anterior logo depois do cancelamento; nenhum card mostra CPU acima de 100%, e a sessão que mostrava 449% num computador de 10 núcleos mostra 45%; a dica do card lista o CPU e a memória de cada aba; o estado ocupado não muda de comportamento; a memória do card é comparada com o monitor do sistema nos três sistemas; a página da 0.8.1 tira das quatro primeiras a marca de pendência conhecida.

Estado em 21/12/2026: as cinco correções entraram na 0.8.1, cada uma com teste novo; o da COR-4 foi conferido falhando sem a correção. A COR-2 era o diário gravando a volta do shell no meio do histórico; a página agora escreve cada trecho depois do anterior. A COR-4 volta a página ao que o computador tem na varredura seguinte ao cancelamento. Na COR-3, a espera de quem volta à tela contava 200 ms, e no WebKitGTK sem GPU o primeiro quadro chega depois disso; agora ela conta dois quadros depois do encaixe, não manda a medida que o PTY já tem e fecha sozinha em 1 s quando nenhum encaixe vem. Os dois envios foram reproduzidos no WebKit e no Chromium com quadro lento simulado, e a correção os zera ali. No mesmo Ubuntu emulado da 0.8.0, três voltas pelo card não mandaram SIGWINCH, e um redimensionamento real chegou uma vez.

Pendências da 0.8.0 que ficam fora da 0.8.1:

| Pendência | Por que fica fora |
| --- | --- |
| Aviso de aba terminada não chega com o app do celular aberto na tela Início | É da casca nativa e pede release nas lojas |
| Aba fechada no computador segue no celular depois de mais de 5 minutos em segundo plano | É o mesmo tratamento que a sessão fechada recebe desde a 0.7.3. Mudar vale para os dois casos e pede tarefa própria |
| Código do QR troca a cada 90 segundos e o anterior deixa de valer na hora | É regra de segurança do pareamento. Mudar pede decisão |
| Avisos nascem desligados numa instalação nova do celular | É padrão escolhido, não defeito |
| Processo filho que ignora o encerramento segue vivo ao fechar a aba | Vale também para a sessão desde antes da 0.8.0 e pede tarefa própria |
| Histórico em disco sem teto global | Pede tarefa própria, com regra de descarte |

## Dependências entre fases

```
0 ─► 1 ─► 2 ─► 3 ─► 4
     │    │
     │    └────────► 5 ─► 6 ─► 7
     └─────────────► 5
```

A Fase 5 pode começar assim que a Fase 1 fecha, em paralelo com a Fase 2; as Fases 3 e 4 dependem da 2; a Fase 6 depende da 5 e a 7 de todas.

## Riscos por fase

| Fase | Risco principal | Sinal de alerta | Resposta |
| --- | --- | --- | --- |
| 0 | Spike 1 ou 6 falha | Go inviável no iOS ou Apple exigindo NetworkExtension | Plano B do documento 06; sidecar mantido; decisão registrada |
| 1 | Extração deixa dependências escondidas do Control | Testes de `check-terminal-sync` ou self test quebrando por módulo ausente | Tabela de extração do documento 04 como lista de conferência; nada de reescrita, só mover |
| 2 | Caminhos da API do Headscale diferentes dos previstos | Erros `control_protocol` na integração | Conferir no `/swagger` do 0.29.3 e ajustar o cliente, não o desenho |
| 3 | Revisão da Apple | Rejeição citando VPN | Texto e notas; ensaio externo; plano B |
| 4 | Texto claro e ciclo de vida do Android | Aviso no pré-lançamento; reconexão lenta | Plugin de segurança de rede; ajuste dos 2 minutos |
| 5 | ConPTY e leitura de processos no Windows | Histórico embaralhado; cards sem agente | Replay na largura atual; reserva por cwd e mtime |
| 6 | Dev Browser e LibreOffice em ambientes variados | Instalação do Chromium falhando | Instruções manuais na aba, como hoje |
| 7 | Certificados e prazos das lojas | Notarização recusada; revisão longa | Orçar na Fase 0; ensaio na Fase 3 |
