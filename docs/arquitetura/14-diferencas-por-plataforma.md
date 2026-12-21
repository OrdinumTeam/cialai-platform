# Diferenças do desktop por plataforma

Este guia reúne o contrato operacional do Cialai em macOS, Linux e Windows. A
especificação detalhada continua em [04-desktop.md](./04-desktop.md); este texto
é a referência curta para desenvolver, testar e explicar diferenças esperadas.

## Estado da verificação

| Sistema | Evidência local em 13/09/2026 | Ainda não verificado |
| --- | --- | --- |
| macOS arm64 | Suíte Rust nativa com 151 casos aprovados e dois ensaios externos ignorados. O caso do instalador do Chromium passou novamente depois do ajuste portável do fixture | Bundle assinado, notarização e instalação limpa |
| Ubuntu 22.04 arm64 | Suíte Rust em contêiner com 145 casos aprovados e dois ensaios externos ignorados | WebKitGTK visível, instaladores e IME real |
| AppImage x86_64 | Em 15/09/2026, no run `34948496705` do público, `smoke.sh` abriu a prévia 0.2.0 corrigida por `fix-appimage.mjs` sob Xvfb no Ubuntu 24.04 e num contêiner Arch com Mesa, WebKitGTK e GVfs do sistema, com a interface renderizada e os processos do WebKit vivos. Sem a correção, a mesma prévia abortou no Arch com `EGL_BAD_PARAMETER` e mostrou `undefined symbol` no GVfs do Ubuntu 24.04 | Sessão Wayland real, GPU física, driver NVIDIA e atualização automática de um AppImage instalado |
| Windows x86_64 | `cargo-xwin check --all-targets` aprovou código e testes para MSVC. Em 14/09/2026 a CI no `windows-2022` rodou a suíte Rust nativa com 159 casos, o núcleo Go, o Jest e o bundle sem assinatura, e o self test mostrou janela, explorador e ConPTY com PowerShell funcionando. Em 24 e 25/09/2026 uma máquina virtual Windows 11 Pro 24H2 com WebView2 137 instalou o NSIS do 0.2.9 e os builds cruzados corrigidos: janela, explorador, ConPTY com PowerShell, Claude Code e Codex até o login e quatro horas sem janela de console; cinco defeitos corrigidos, registrados em `docs/evidence/plano-2026-09-18/windows/README.md`. Em 25/09/2026 um notebook real confirmou o teclado com o instalador 0.2.10 | Máquina física x64 com medições, Windows 10, WebView2 com GPU, IME, MSI e Authenticode |

O contêiner Linux teve limite de 6 GiB e dois CPUs e foi removido ao final. O
cross check Windows usou `CIALAI_SKIP_WINDOWS_RESOURCES=1` porque o host não
tinha `llvm-rc`; portanto ele não valida o arquivo de recursos. A CI remota
executou os três sistemas em 14/09/2026; assinaturas de plataforma continuam
como trabalho preparado, não como evidência de execução.

Desde 25/09/2026 o instalador NSIS também sai de um Mac, sem runner Windows:
`npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles
nsis --config src-tauri/tauri.ci.conf.json` em `apps/desktop`, com `llvm`,
`lld` e `nsis` do Homebrew, o Tor de Windows encenado por `fetch-tor.mjs
--stage` e o sidecar recompilado por `build-tunnel.mjs` para o alvo. Esse
pacote não tem MSI, não tem Authenticode e não entra no `latest.json`: serve
para teste manual e para uma correção de uma plataforma só por trás do link
estável do site.

## Janela, menu e aparência

| Tema | macOS | Linux | Windows |
| --- | --- | --- | --- |
| Moldura | Barra sobreposta, título oculto e botões nativos ocultos; controles coloridos na toolbar | Sem barra de título nativa; controles e bordas de redimensionamento próprios | Moldura própria, sombra e controles na toolbar |
| Efeito | Vibrancy na barra lateral | Fundo opaco, sem efeito nativo | Mica a partir do build 22621, com falha não fatal |
| Abertura | Animação nativa do quadro | X11 anima posição e tamanho. Wayland abre direto no tamanho final | `SetWindowPos` atualiza o quadro em pixels físicos |
| Menu | Menu nativo, inclusive Editar para o WKWebView, e botão na toolbar | Botão na toolbar com ações no DOM | Botão na toolbar com ações no DOM |
| Idioma | Menu de início localizado pelo Rust e menubar da interface refeita ao trocar de idioma | Menu da toolbar no idioma da interface | Menu da toolbar no idioma da interface |
| Tela cheia | Escape tem guarda contra saída acidental | Escape segue o comportamento da página | Escape segue o comportamento da página |
| Texto | San Francisco e SF Mono quando disponíveis | Fonte do sistema e família Linux | Segoe UI e Cascadia quando disponíveis |

Atualização de 06/10/2026: busca, menu da aplicação e controles de janela ocupam
a mesma toolbar de 52 px nos três sistemas. No macOS, vermelho fecha, amarelo
minimiza e verde alterna tela cheia; no Linux e Windows, os controles minimizam,
maximizam ou restauram e fecham. Até 800 px de largura disponível, a busca vira
um ícone e o subtítulo e o texto de conexão ficam ocultos. A recuperação da
janela restaura os controles nativos se a interface não carregar. Verificação
e limites desta mudança estão em [barra-da-janela](../evidence/barra-da-janela/README.md).

Nos três sistemas, a confirmação de saída e as mensagens do núcleo usam o idioma escolhido na interface, gravado pelo comando `app_set_locale`. O app não tem ícone de bandeja.

No Wayland, o compositor controla a posição. Restaurar posição e centralizar o
splash podem não produzir efeito. Os controles da toolbar e as bordas de
redimensionamento usam as operações do compositor, sem simular posicionamento.

Se a recuperação ativar a moldura nativa no Wayland, a barra de título é um
`HeaderBar` do GTK criado pelo tao, que fixa
nele minimizar, maximizar e fechar à direita e reaplica essa ordem a cada troca
de `resizable`. `window/linux_buttons.rs` tira a ordem fixa na abertura e depois
de cada troca, e a barra passa a seguir `gtk-decoration-layout`, o reflexo do
`button-layout` do GNOME e do ajuste equivalente do KDE, inclusive quando a
pessoa muda o ajuste com o app aberto. Se a moldura nativa for ativada no X11,
e na AppImage, que força o X11, quem a desenha é o gerenciador de janelas, que
já segue o sistema. Esse ajuste não altera a ordem dos controles da toolbar.

O terminal usa JetBrains Mono empacotada somente como último recurso no Linux.
A licença OFL acompanha a fonte no pacote. macOS e Windows priorizam as fontes
nativas dos respectivos sistemas.

## Terminal e processos

| Comportamento | macOS | Linux | Windows |
| --- | --- | --- | --- |
| Shell inicial | Shell do usuário em modo de login | Shell do usuário em modo de login | PowerShell 7, Windows PowerShell ou `cmd.exe` |
| Terminal virtual | PTY Unix | PTY Unix | ConPTY |
| Árvore de processos | Backend Darwin | `sysinfo` e detalhes de `/proc` | `sysinfo`, working set privado e Job Object |
| Encerramento | Sinal para o grupo e término forçado após o prazo | Sinal para o grupo e término forçado após o prazo | Interrupção graciosa e encerramento do Job Object após o prazo |
| Retomada | Sintaxe POSIX | Sintaxe POSIX | Sintaxe PowerShell ou cmd conforme o shell |

Os cards somam CPU e memória da árvore do shell nos três sistemas. A CPU é
medida entre duas amostras e 100% equivale a um núcleo. A memória é o
`ri_phys_footprint` no macOS, o PSS de `smaps_rollup` no Linux, com RSS como
reserva, e o working set privado no Windows. No Linux, pasta atual,
executável, argv e ambiente são relidos do `/proc` a cada amostra, porque o
snapshot do `sysinfo` guarda esses campos da primeira leitura do pid e não
acompanha `cd` nem `exec`. Um lançador que só cita o agente num argumento,
como `python3 wrai.py claude`, não define o perfil: vale o ambiente do CLI
que ele abre. O uso do plano do Codex também é lido dos homes que as sessões
abertas indicam por `CODEX_HOME`, inclusive fora de `~/.codex*`.

O Windows exige 10 21H2 ou mais novo. ConPTY pode refluir a saída durante o
redimensionamento e PowerShell 5.1 não oferece todos os modos de colagem do
PowerShell 7. A preferência Terminal guarda shell, argumentos, `LANG` e prefixos
de `PATH`; a escolha padrão muda por sistema.

Três cuidados evitam linhas misturadas na saída de quem desenha a tela, como o
Claude Code, depois de horas de uso. O xterm de cada sessão deste computador
nasce com `windowsPty`, o ConPTY e o build que `app_platform` lê por
`RtlGetVersion`: o xterm passa a tratar o ganho de linhas como o ConPTY e só
reflui as linhas sozinho a partir do build 21376, em que o ConPTY deixou de
refluir. A sessão de um Broto não leva a informação, porque o PTY dela pode ser
de outro sistema. O Rust só pede tamanho ao PTY quando o tamanho muda, então a
renovação da posse a cada 5 s e a devolução do tamanho local ao trocar de
sessão não chegam ao ConPTY, que pode redesenhar a tela a cada pedido. E a
renovação repete o tamanho do último encaixe: antes ela levava o tamanho do
momento da posse, e depois de maximizar a janela, abrir um painel ou trocar a
fonte o terminal voltava ao tamanho antigo em até 5 s e voltava de novo na
tecla seguinte. A causa foi deduzida do código e da documentação do xterm. Em
06/11/2026, numa máquina virtual com Windows 11 e WebView2 156, a 0.4.0 voltou
ao tamanho antigo depois de maximizar e de restaurar, e o build da 0.6.0
manteve o tamanho em dez passos de maximizar, restaurar, recolher as colunas e
trocar a fonte. A máquina não tem GPU real, então a parte do WebGL só se prova
com uso contínuo num Windows com GPU.

O ConPTY nasce perguntando a posição do cursor e só inicia o shell depois da
resposta. O Rust responde com a posição que o xterm tinha ao abrir a sessão e
tira a pergunta da saída, então nenhum xterm responde de novo e a sessão abre
mesmo fora da tela ou antes de o app ter a concessão de largura.

No Windows em release o app é subsistema GUI e não tem console. Todo processo
auxiliar de console, como `git.exe`, `cialai-tunnel.exe`, `soffice` e o
Chromium, nasce com `CREATE_NO_WINDOW` por
`platform::configure_background_command`, e
`tools/check/desktop-background-commands.mjs` reprova qualquer `Command::new`
de produção sem essa chamada na mesma função. O sidecar Go ainda sai como
subsistema GUI por `-H=windowsgui`, e os inícios dele ficam limitados a dez por
janela de dez minutos, para um crash loop não multiplicar processos. O nightly
roda o self test também sobre o binário de release, contando janelas de console
novas; em 24 e 25/09/2026 quatro horas de uso numa máquina virtual Windows 11
não mostraram nenhuma janela de console.

O terminal exibido usa WebGL quando o addon carrega. Num runner do Windows sem
GPU o WebView2 desenha esse WebGL por SwiftShader e a página ficou lenta a
ponto de não responder ao WebDriver. Na máquina virtual Windows 11 sem driver
de vídeo dedicado, com WebView2 137, o addon nem chega a carregar e o xterm
roda no renderizador DOM sem travar; o app registra a GPU do contexto do xterm
para diagnóstico. A medição com uma GPU real continua pendente.

Cada troca de sessão abre um contexto WebGL para o terminal exibido. O addon
não devolve o contexto ao ser descartado e o navegador só o solta no coletor
de lixo, então o contexto da sessão que sai da tela é perdido de propósito, por
`WEBGL_lose_context`, logo depois do descarte. Quando o contexto do terminal em
tela se perde, por troca de monitor ou queda do driver, o xterm volta ao
renderizador DOM, que mede a célula de outro jeito; o terminal é encaixado e
redesenhado na hora, em vez de ficar com as colunas do WebGL.

### Foco, CSP e PATH no Windows

No Windows o app nunca pede foco ao webview em resposta a `Focused(true)` ou
`Resized`. O Tauri sintetiza `Focused` a partir do `GotFocus` do próprio
WebView2, então a chamada devolvia o foco a quem acabou de entregá-lo e as
duas janelas do WebView2 trocavam o foco sem parar, 69 vezes em 45 s na
medição de 25/09/2026: teclado e roda do mouse mortos, cliques vivos. A
chamada de `window::focus_webview` nesses eventos fica sob
`cfg(not(target_os = "windows"))` em `lib.rs`.

O `style-src` da CSP não recebe hash. O Tauri acrescentaria o hash do `<style>`
do `index.html`, e com um hash presente o navegador ignora `'unsafe-inline'`
e bloqueia a folha que o xterm injeta em tempo de execução: terminal sem
cores e sem a JetBrains Mono. `dangerousDisableAssetCspModification:
["style-src"]` em `tauri.conf.json` mantém a política como escrita, nos três
sistemas.

O PATH dos shells no Windows tem candidatos padrão, a pasta `bin` local do
usuário, a pasta do npm em `%APPDATA%`, os links do winget, `~/.cargo/bin` e
`~/scoop/shims`, e o `Path` de máquina e de usuário é lido do registro a cada
shell novo. Um `claude` ou `codex` recém instalado é achado sem reiniciar o
app e sem prefixo manual, que era o que o 0.2.9 exigia.

O ConPTY liga o relato de foco, modo 1004, em todo shell novo; o xterm responde
`ESC[I` e `ESC[O`, e o PSReadLine do Windows PowerShell os ecoa como `[I`. A
interface descarta esses dois relatos no Windows antes do `pty_write`, por
`isTerminalFocusReport`.

## Atalhos

No macOS, Mod significa Command e mantém os glifos nativos. Linux e Windows
reservam Ctrl Shift quando o terminal está focado para não capturar combinações
do shell.

| Ação | macOS | Linux e Windows |
| --- | --- | --- |
| Nova sessão | ⌘T | Ctrl Shift T |
| Fechar | ⌘W | Ctrl Shift W |
| Buscar arquivo | ⌘P | Ctrl Shift P |
| Buscar no terminal | ⌘F | Ctrl Shift F |
| Buscar no editor | ⌘F | Ctrl F |
| Apagar linha | ⌘⌫ | Ctrl Shift Backspace |
| Copiar no terminal | ⌘C | Ctrl Shift C ou Ctrl Insert |
| Colar no terminal | ⌘V | Ctrl Shift V ou Shift Insert |
| Dev Browser | ⇧⌘B | Ctrl Shift B |
| Paleta | ⌘K | Ctrl Shift K |
| Excluir na árvore | ⌘⌫ | Delete ou Ctrl Shift Backspace |

Salvar no editor usa Mod S. Mover cards usa Option com seta no macOS e Alt com
seta nos demais sistemas, e a dica de arrasto do explorador nomeia a tecla do
sistema em uso.

Dois limites conhecidos no Windows desde 25/09/2026: `Ctrl Shift 0` é reservado
pelo sistema para a troca de layout de teclado e não chega ao app, então o
reset de fonte do terminal fica sem atalho lá; e `Ctrl Shift V` no terminal
abre, na primeira vez, o pedido de permissão do WebView2 para a área de
transferência.

## Caminhos e integrações

| Recurso | macOS | Linux | Windows |
| --- | --- | --- | --- |
| Configuração | `~/Library/Application Support/br.com.ordinum.cialai` | `~/.config/br.com.ordinum.cialai` | `%APPDATA%\br.com.ordinum.cialai` |
| Dados e jornais | `~/Library/Application Support/br.com.ordinum.cialai` | `~/.local/share/br.com.ordinum.cialai` | `%LOCALAPPDATA%\br.com.ordinum.cialai` |
| Cache do Chromium | `~/Library/Caches/ms-playwright` | `~/.cache/ms-playwright` | `%LOCALAPPDATA%\ms-playwright` |
| Gerenciador de arquivos | Finder | Gerenciador padrão | Explorer |
| Observação de arquivos | kqueue | notify | notify |
| Lixeira | API do sistema | API do sistema | API do sistema |
| Áudio e vídeo no editor | O que o WebKit do sistema toca: MP4, MOV, M4A, AAC, MP3, WAV e FLAC; WebM e Ogg dependem da versão do macOS | No deb e no rpm, o que os plugins do GStreamer instalados tocam; H.264 e AAC costumam pedir o `gst-libav`. No AppImage, o WAV, com os plugins embutidos | O que o WebView2 toca: MP4, WebM, Ogg, M4A, MP3, WAV e FLAC |
| Comando `cialai` | `~/.local/bin/cialai` | `~/.local/bin/cialai` | `%LOCALAPPDATA%\Programs\Cialai\bin\cialai.cmd` |

### Comando cialai no terminal

O app grava o comando na primeira abertura e confere o conteúdo a cada abertura,
então ele se conserta sozinho quando o aplicativo muda de lugar. O corpo muda por
sistema:

| Sistema | Corpo | Por quê |
| --- | --- | --- |
| macOS | `open -b br.com.ordinum.cialai` | Resolve pelo identificador do pacote, sobrevive a renomear e a mover, e entrega ao launchd, então fechar o terminal não derruba o app |
| Linux | guarda com `pgrep` e depois `setsid` no executável | Não existe equivalente ao `open`. Sem instância única, a guarda evita um segundo processo disputando preferências, jornal, porta do túnel e perfil do Dev Browser |
| Windows | `start ""` num `.cmd` gravado em CRLF | Devolve o console na hora. Chamar o executável direto prenderia o terminal até o app sair |

No POSIX o app **não edita arquivo de shell**. Quando `~/.local/bin` está fora do
PATH, as Preferências mostram a linha exata para o usuário colar. A sondagem lê o
PATH de um shell de login, e não o do processo, porque um app aberto pelo Dock no
macOS herda o PATH do launchd.

No Windows a decisão se inverte: o PATH do usuário é o valor `Path` em
`HKCU\Environment`, mecanismo por usuário e sem administrador, então o app
acrescenta a pasta sozinho. O valor é lido sem expandir, para não destruir
entradas como `%USERPROFILE%`, e `setx.exe` nunca é usado porque trunca em 1024
caracteres.

Caminhos enviados à interface usam barras normais em todos os sistemas. Entradas
Windows aceitam barras normais e invertidas. Links são recriados somente no
Unix; no Windows, a operação evita seguir reparse points.

### Onde o contrato é aplicado

O contrato tem duas fronteiras, e nenhuma delas fica no meio do código.

| Lado | Fronteira | O que faz |
| --- | --- | --- |
| Rust | `platform::to_portable` | Todo caminho que sai para a interface passa por ela: `workspace::files`, o `cwd` do processo em `workspace::procs`, o `cwd` da sessão em `workspace::terminal` e a pasta pessoal de `PlatformInfo`. `sep` também é a barra normal, para o mesmo objeto não anunciar duas formas |
| Rust | `dunce::canonicalize` | Todo caminho resolvido que sai do crate sem passar por `to_portable`, como o `staticDir` entregue ao sidecar Go em `tunnel::MobileSite`. O `canonicalize` da biblioteca padrão devolve o prefixo `\\?\` no Windows, que o sidecar não entende |
| Interface | `packages/ui/src/lib/paths.js` | `portablePath` normaliza o que entra por outra porta, e o diálogo nativo do Windows é a única que existe. `chooseDirectory`, `chooseFile` e `chooseSavePath` normalizam o que devolvem, e `createSession` normaliza a pasta que guarda |

`pathRoot` reconhece a raiz de uma unidade, `C:/`, a de um compartilhamento de rede, `//servidor/pasta`, e a do Unix. `dirName` devolve `null` na raiz, em vez de subir para um caminho que o Rust recusa por não ser absoluto, e `isInside` não diferencia maiúsculas no Windows. Para mostrar um caminho no estilo do sistema existe `displayPath`.

### Abertura da janela

A rede de segurança da abertura decide por sinal positivo da interface, `splash_ready` ou `window_grow`, e não pela visibilidade da janela: toda configuração nasce com `visible: true`, então a guarda antiga nunca agia. Sem sinal dentro do prazo, a janela cresce, volta a ser redimensionável e, quando não tem moldura própria, ganha a do sistema, para poder ser movida e fechada.

`apps/desktop/index.html` traz um estado inicial estático com fundo opaco da marca e região de arraste, visível enquanto `#root` está vazio. O fundo transparente da casca ficou restrito ao macOS, onde o vibrancy precisa dele. `initPlatform` disputa com um prazo, para uma promessa que nunca resolve não impedir a montagem do React. E a montagem da rede, que é a página do celular, a ponte e o supervisor do túnel, degrada com o motivo registrado em vez de derrubar o `setup`.

O Dev Browser procura Chromium e Chrome nos locais conhecidos e no cache do
Playwright. Se não encontrar um executável, instale com `npx playwright install
chromium` ou indique o binário em Preferências. O LibreOffice é descoberto em
aplicativos do macOS, no `PATH` e diretórios Linux conhecidos, ou em Program
Files e `PATH` no Windows.

No Linux, falhas gráficas do WebKitGTK podem ser diagnosticadas separadamente
com `WEBKIT_DISABLE_DMABUF_RENDERER=1` e
`WEBKIT_DISABLE_COMPOSITING_MODE=1`. Essas variáveis são alternativas de
diagnóstico, não padrões do produto.

## Energia durante o uso remoto

A preferência Manter ativo durante o uso remoto, gravada como
`network.keepAwakeWhilePaired`, vem desligada. Desligada, o Cialai não cria
assertiva nem inibidor e a energia segue a política do sistema. Ligada, o app
impede o repouso por inatividade enquanto houver pelo menos um celular com
sessão aberta no túnel e libera o pedido quando o último celular desconecta,
quando a preferência é desligada, quando o núcleo do túnel para e quando o app
sai. A tela continua apagando pelo próprio temporizador e a tampa continua
valendo nos três sistemas.

| Tema | macOS | Linux | Windows |
| --- | --- | --- | --- |
| Pedido | `IOPMAssertionCreateWithName` com `PreventUserIdleSystemSleep` | Inibidores por D-Bus no logind, no GNOME e em `org.freedesktop.PowerManagement` | `SetThreadExecutionState` com `ES_CONTINUOUS` e `ES_SYSTEM_REQUIRED` |
| Como conferir | `pmset -g assertions` lista `Cialai com celular conectado` | `systemd-inhibit --list` e `gnome-session-inhibit --list` | `powercfg /requests` num terminal de administrador, na seção SYSTEM |
| Evidência | Assertiva real criada e liberada em 14/09/2026 | Não verificado | Não verificado |

O app registra em `app.log` quando a vigília fica ativa, quando é liberada e
quando o sistema recusa o pedido. Uma recusa não afeta o túnel e o pedido é
tentado de novo na próxima conexão ou desconexão.

No macOS, a assertiva não impede o repouso pela tampa, pelo menu Apple ou por
falta de bateria. A sessão de 20 minutos sem repouso por inatividade ainda
aguarda validação física.

No Linux, o Cialai considera a vigília ativa quando pelo menos um destes pedidos
é aceito:

- bloqueio `idle` do `org.freedesktop.login1`, respeitado pelo logind quando
  `IdleAction` está configurado;
- `org.gnome.SessionManager.Inhibit` com o sinalizador de suspensão, que o
  gnome-settings-daemon consulta antes da suspensão automática;
- `org.freedesktop.PowerManagement.Inhibit`, oferecido por gerenciadores de
  energia como os do KDE Plasma e do XFCE.

O GNOME não consulta o bloqueio `idle` do logind para suspender por
inatividade, por isso o pedido ao gerenciador de sessão é necessário. Nesse
ambiente, o inibidor de suspensão também pode fazer o comando Suspender do menu
não agir enquanto houver celular conectado; a tampa segue a configuração do
logind. Nenhum dos pedidos mantém a tela acesa ou impede o bloqueio de tela.
Sem barramento de sessão ou de sistema, sem logind ou com um gerenciador de
energia que ignora esses serviços, como em alguns gerenciadores de janelas,
contêineres e WSL, a política normal continua valendo.

No Windows, uma thread própria do Cialai cria e libera o pedido, porque
`SetThreadExecutionState` vale só para a thread que chamou. Em computadores com
Modern Standby, que `powercfg /a` identifica como S0 Low Power Idle, o pedido
reinicia o temporizador de repouso, mas há aparelhos que entram em espera
conectada depois que a tela apaga mesmo com ele ativo. Nessa espera, a política
de rede do sistema decide se o Wi-Fi continua ligado, e o celular pode perder a
conexão. Tampa e botão de energia levam à espera em qualquer caso. O Cialai não
mantém a tela acesa nem usa `PowerRequestExecutionRequired`; o comportamento
num aparelho físico com Modern Standby ainda não foi verificado.

## Barra de IA

A barra lê o uso do plano e as sessões de cada perfil de Claude Code e Codex
nos três sistemas; o que muda é onde a credencial mora, se existe cache do
Claude Desktop e até onde o clique numa sessão consegue levar. O detalhe está
em [15-barra-de-ia.md](./15-barra-de-ia.md).

| Tema | macOS | Linux | Windows |
| --- | --- | --- | --- |
| Credencial do Claude Code | Chaveiro do login por `security find-generic-password`, com cache de cinco minutos, nunca escrita | `<pasta>/.credentials.json`, nunca escrito | `<pasta>/.credentials.json`, nunca escrito |
| Pasta `~/.claude-<slug>` vira perfil | Item do chaveiro com o sufixo da pasta | O `.credentials.json` existe | O `.credentials.json` existe |
| Cache do Claude Desktop | `~/Library/Application Support/Claude/Cache/Cache_Data` | Sem Claude Desktop; a fonte é pulada | `%APPDATA%\Claude\Cache\Cache_Data` |
| Foco de uma sessão fora do estúdio | App dono pela árvore de processos e aba por tty no Terminal e no iTerm2 | Sem app dono; nada acontece | Sem app dono; nada acontece |
| Atalho para abrir ou recolher a barra | Shift Cmd N no menu Visualizar | Ctrl Shift A, porque Ctrl Shift N é a variante segura de novo arquivo dentro do terminal | Ctrl Shift A, pelo mesmo motivo |
| Foco de uma sessão dentro do estúdio | Evento `notch://focus-session` com o card | Igual | Igual |
| Chamadas HTTP | `/usr/bin/curl` | `/usr/bin/curl`, senão `PATH` | `System32\curl.exe`, senão `PATH` |

Sem `curl` a fonte fica com estado `curlMissing` e a próxima da cascata entra.
Os processos auxiliares da barra, `security`, `curl`, `claude` e `osascript`,
passam por `platform::configure_background_command`. Linux e Windows foram
escritos sem execução nesta linha; a leitura do `.credentials.json` e do cache
do Windows aguarda uma máquina real.

## Empacotamento

| Sistema | Formatos | Política de distribuição |
| --- | --- | --- |
| macOS | `app` e `dmg` | Developer ID, hardened runtime e notarização nas releases |
| Linux | `deb`, `rpm` e `AppImage` | Build de referência em Ubuntu 22.04, AppImage pós-processado por `fix-appimage.mjs`, sem assinatura de código |
| Windows | `nsis` e `msi` | Authenticode nas releases e pacote sem assinatura em nightly |

O sidecar precisa ser compilado para o triplo de destino antes do Tauri. A CI, que só
roda quando o dono do projeto dispara, prepara bundles sem credenciais; publicar, assinar e criar
release pertencem a fluxos separados.

### AppImage em distribuições novas

O AppImage sai do `tauri build` com o linuxdeploy no Ubuntu 22.04 e passa por
`tools/release/fix-appimage.mjs` antes do anexo da CI e antes da assinatura do
atualizador na release. Sem esse passo, a prévia 0.2.0 abortava ao abrir no
Arch com Mesa 26 e no Ubuntu recente.

| Mudança | Motivo |
| --- | --- |
| Saem do bundle as famílias `libwayland`, `libxcb`, `libX11`, `libXau`, `libXdmcp`, `libXext`, `libXfixes`, `libdrm`, `libgbm`, `libEGL`, `libGL`, `libgallium` e `libvulkan`, e as bases `libexpat`, `libz`, `libzstd`, `libffi`, `libelf`, `libstdc++` e `libgcc_s` | O WebKit abre o `libEGL_mesa` e o `libgallium` do sistema. Com as cópias do Ubuntu 22.04 no bundle, as dependências deles eram resolvidas pelas versões antigas e o EGL falhava com `EGL_BAD_ALLOC` ou `EGL_BAD_PARAMETER`, seguido de `Aborting` |
| O RUNPATH de todo ELF do bundle aponta para `usr/lib` | O `WebKitWebProcess` e o `WebKitNetworkProcess` tinham `RUNPATH=$ORIGIN` numa pasta sem bibliotecas e só achavam a `libwebkit2gtk` embutida pelo `LD_LIBRARY_PATH`; sem ele, carregavam a do sistema |
| AppRun próprio, em `tools/release/appimage/AppRun` | O AppRun do linuxdeploy exportava `PATH`, `LD_LIBRARY_PATH`, `PYTHONHOME`, `PYTHONPATH`, `PERLLIB` e `QT_PLUGIN_PATH`, herdados pelos terminais. O novo define só tema, módulos e dados do GTK, GdkPixbuf e GSettings do bundle |
| `GIO_MODULE_DIR` aponta para os módulos GIO do bundle e `GIO_EXTRA_MODULES` sai do ambiente; `GTK_PATH` fica só com o bundle | A GLib 2.72 embutida carregava o `libgvfsdbus.so` do sistema e falhava com `undefined symbol: g_task_set_static_name`. O TLS do WebKit vem do `libgiognutls.so` embutido |
| Os plugins do GStreamer listados em `tools/release/gstreamer-plugins.mjs` entram no bundle pelo `bundleMediaFramework` do Tauri, com a pasta preparada antes do build; `GST_PLUGIN_SYSTEM_PATH_1_0`, `GST_PLUGIN_PATH_1_0` e `GST_PLUGIN_SCANNER_1_0` apontam só para eles | O GStreamer 1.20 embutido procurava plugins em `/usr/lib/x86_64-linux-gnu/gstreamer-1.0`, que não existe no Arch e, no Ubuntu 24.04 ou mais novo, só tem plugins de um GStreamer mais novo, que ele recusa. Sem o `autoaudiosink`, o `WebKitWebProcess` abortava no primeiro som, como o alerta de um terminal fora de vista |
| Reempacotamento com appimagetool 1.9.1 e o runtime estático `20251108` do type2-runtime, fixados por SHA 256 | O runtime estático abre sem `libfuse2` instalado |

Continuam no bundle o WebKitGTK 4.1, o JavaScriptCore, a libsoup, a ICU 70, o
GTK 3, a GLib, o GStreamer e o libxml2, que não existem em todas as
distribuições nas versões do build; o Arch já trocou o soname do libxml2. O piso
continua sendo a glibc 2.35 do Ubuntu 22.04.

O AppRun mantém `GDK_BACKEND=x11`. O WebKitGTK do Ubuntu 22.04 cai no backend
Wayland do GTK, como registrado em tauri-apps/tauri#8541, e a animação de
abertura precisa posicionar a janela, o que o Wayland não permite. Em sessões
Wayland o app abre pelo XWayland; `CIALAI_GDK_BACKEND=wayland` troca o backend
para diagnóstico. O teste nativo sem X11 que funcionou no Arch usou o WebKitGTK
2.52 do sistema, não o embutido.

O AppRun também continua entrando em `$APPDIR/usr` antes de abrir o app. O
linuxdeploy-plugin-gtk troca `/usr` por `././` dentro da `libwebkit2gtk`, e o
WebKit acha os processos auxiliares por caminho relativo ao diretório de
trabalho. O diretório de onde o app foi aberto fica em `OWD`, e processos filhos
precisam de diretório de trabalho explícito.

O sidecar `cialai-tunnel` fica dentro da imagem, em `$APPDIR/usr/bin`, ao lado
do `cialai-desktop` real. O supervisor o procura por `std::env::current_exe()`
e, no Linux, prefere `$APPDIR/usr/bin` quando o AppRun definiu a variável.
`$APPIMAGE`, o caminho do arquivo baixado, nunca decide o sidecar, e um
`cialai-tunnel` solto ao lado do `.AppImage` não é lido, porque o atualizador
troca só a imagem e deixaria o sidecar numa versão diferente.
`CIALAI_TUNNEL_BIN` continua valendo para desenvolvimento. Quando o sidecar não
é encontrado, o `app.log` registra `sidecar não encontrado` com o caminho
tentado. O smoke de `appimage-smoke.yml` falha se nenhum `cialai-tunnel` nascer
de dentro do `APPDIR` ou se `tunnel/tunnel.log` não for criado no `HOME`
isolado, e roda em todo PR que toque `apps/desktop/src-tauri/src/tunnel`.

No Debian e no Ubuntu, o `.deb` é a alternativa ao AppImage e usa o WebKitGTK e
as bibliotecas do próprio sistema:

```sh
cd ~/Downloads
wget https://cialai.com.br/downloads/Cialai_amd64.deb
sudo apt install ./Cialai_amd64.deb
cialai-desktop
```

No Fedora e no openSUSE, o equivalente é o `Cialai_x86_64.rpm`. O smoke de
`appimage-smoke.yml` e a checagem de conflitos com o Mesa estão descritos em
[10-ci-cd-e-distribuicao.md](../engenharia/10-ci-cd-e-distribuicao.md).

## Conectividade com o celular

A conectividade automática sobe igual nos três sistemas quando o app abre, sem
servidor Headscale e sem Docker: identidade Ed25519, ouvinte QUIC em UDP 4740
ou porta livre, mapeamento por UPnP, NAT-PMP ou PCP, STUN opcional, anúncio
DNS-SD na rede local e serviço onion do Tor de salto único como encontro e
reserva. O que muda por sistema é o Tor empacotado:

| Alvo | Tor no desktop |
| --- | --- |
| macOS arm64 e x86_64 | Tor Expert Bundle 15.0.22 com tor 0.4.9.12, conferido por SHA-256 e assinado com Developer ID nas releases |
| Linux x86_64 | Tor Expert Bundle 15.0.22 com tor 0.4.9.12, conferido por SHA-256 |
| Linux arm64 | Sem pacote do Tor; o build sai sem a conexão de reserva e o caminho direto continua |
| Windows x86_64 | Tor Expert Bundle 15.0.22 com tor 0.4.9.12, conferido por SHA-256 |

O comportamento em redes e aparelhos reais segue pendente no roteiro
`docs/testes/roteiro-conectividade.md`.

## Como validar

Em qualquer sistema, gere o sidecar antes da suíte e limite Rust a dois jobs:

```sh
npm ci
npm run sidecar --workspace @cialai/desktop
CARGO_BUILD_JOBS=2 npm test
```

No Linux, execute também a interface sob X11 e Wayland quando houver um desktop
real. No Windows, valide PowerShell 7, Windows PowerShell, `cmd.exe`, WebView2 e
os dois instaladores. Esses ensaios só devem mudar de pendentes para aprovados
depois da execução no sistema correspondente.
