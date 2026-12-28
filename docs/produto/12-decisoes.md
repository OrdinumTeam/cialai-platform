# Registro de decisões

Uma entrada por decisão, com contexto, decisão, alternativas e consequências. Entradas novas entram no fim com número sequencial e data. As quatro primeiras foram confirmadas pelo usuário em 12/09/2026; as demais vieram da análise técnica e das duas revisões de arquitetura do mesmo dia.

## Estado em 13/09/2026

O estado abaixo se refere à aplicação da decisão nesta linha, não à conclusão de todas as fases que dependem dela.

| Decisão | Estado | Limite atual |
| --- | --- | --- |
| 001 | Implementado | Nome, bundle e esquema adotados |
| 002 | Implementado | Headscale auto hospedado e `ControlAdmin` adotados |
| 003 | Preparado | Escopo de paridade adotado; primeira versão pública segue pendente |
| 004 | Implementado | Apache 2.0, `LICENSE` e `NOTICE` presentes |
| 005 | Implementado | Tauri e extração Rust adotados no macOS |
| 006 | Preparado | Expo e WebView adotados; builds nativos permanecem pendentes |
| 007 | Implementado | Borda Go serve o recurso móvel |
| 008 | Preparado | Sidecar implementado e bindings gerados; aparelhos permanecem pendentes |
| 009 | Implementado | Proxy fixo, nonce e cookie integrados |
| 010 | Implementado | Token fica fora da página e segredo protege a ponte |
| 011 | Implementado | Política foi exercitada localmente com dois usuários |
| 012 | Implementado | Payload textual e leitor QR adotados |
| 013 | Preparado | Subprotocolo existe; plano B não foi ativado |
| 014 | Preparado | Desde 14/09/2026 o Info.plist declara criptografia isenta de documentação, sem distribuição na França; declaração francesa e confirmação jurídica pendentes |
| 015 | Implementado | Marca, acento, sessões e ANSI aplicados |
| 016 | Implementado | Em 14/09/2026 o GitHub Actions publicou a prévia `v0.1.0` e o Codemagic enviou o build 1 ao TestFlight interno e o AAB à faixa interna do Play |
| 017 | Implementado | Entrada pública em inglês e interface em três idiomas estão integradas |
| 018 | Implementado | Tokens `--mac-*` foram mantidos |
| 019 | Implementado | Esquema Ctrl Shift exercitado no Windows 11 em 25/09/2026; `Ctrl Shift 0` fica reservado pelo sistema |
| 020 | Implementado | Arraste para fora segue só no macOS; desde 14/09/2026 a leitura de arquivos pelo celular também vale no Windows pela tarefa 6.4 |
| 021 | Implementado | Extração usou o working tree inventariado; commit no Control segue como dependência do usuário |
| 022 | Implementado | Go 1.26.5 está fixado no módulo e nos workflows |
| 023 | Implementado | Fundação e aceite externo permanecem separados nos registros |
| 024 | Implementado | Inventário e check da origem estão versionados |
| 025 | Implementado | Resultado local do spike 3 está registrado com limites |
| 026 | Implementado | Pendências dos demais spikes estão registradas sem aceite indevido |
| 027 | Implementado | Fases locais avançaram com pendências preservadas |
| 028 | Implementado | Vite 7.3.6 e plugin React 5.2.0 estão fixados |
| 029 | Implementado | Ícone provisório foi aplicado e depois conferido na tarefa 1.7 |
| 030 | Implementado | Suíte Rust usa casos elegíveis e contagem real no handoff |
| 031 | Implementado | SheetJS oficial e esbuild corrigido estão no lockfile |
| 032 | Preparado | Codemagic concentra os builds móveis; execução em aparelhos permanece pendente |
| 033 | Preparado | Soak curto registrado; execução contínua de 24 horas permanece pendente |
| 034 | Preparado | Dependências externas e critérios de aceite continuam explícitos |
| 035 | Implementado | Português do Brasil, inglês e espanhol neutro adotados nas interfaces, no núcleo nativo do desktop e nos metadados do app móvel |
| 038 | Implementado | Estado de atividade derivado de `agentTurn` e `outputAgeMs`, com leitor único no Rust e função pura única na interface |
| 039 | Implementado | Caixa de texto do celular com Inserir e Enviar como ações separadas, na página e sem passar pelas lojas |
| 040 | Implementado | Apresentação do card com o Rust como fonte de verdade, e `list_dirs` devolvendo só nomes de pasta dentro de limites do servidor |
| 041 | Implementado | O app móvel abre sempre no início, substituindo o trecho Abertura do app da decisão 037 |
| 042 | Implementado | Troca de conta dos agentes por escolha de pasta, sem tocar em credencial, valendo para sessões novas |
| 043 | Implementado | Grafo da documentação numa aba do estúdio, só com Markdown e as pastas que levam até eles; vistas, escopo e ligações revistos pela 076 |
| 044 | Implementado | Comando `cialai` instalado pelo app; desde a 0.2.9 o Linux recebe um bloco guardado no arquivo do shell |
| 045 | Implementado | No Windows o app não pede foco ao webview em evento de foco e o `style-src` fica sem hash |
| 046 | Preparado | Início do celular com retrato enviado pela página, pedido ao abrir o terminal, favoritos no aparelho e ícones lucide por `react-native-svg`; testes passam, conferência em aparelho pendente de novo build nativo |
| 047 | Preparado | Projetos com atalhos por computador e sessão nova em três etapas na página, com agente e conta escolhidos para a sessão; testes e capturas passam, fluxo completo em aparelho pendente de novo build nativo |
| 048 | Preparado | Teclado especial e comandos rápidos na página do terminal, com sequências conferidas contra o xterm e em PTY local com bash, less, vim, Claude Code e Codex; conferência em aparelho pendente |
| 051 | Preparado | Primeiro acesso no início com convite ilustrado e as abas que dependem de computador travadas por uma guarda única na navegação; testes passam, conferência em aparelho pendente |
| 053 | Pendente | Escopo inicial do Cialai Pro registrado no documento 17; Multi-Device Sessions e Agents Manager sem código |
| 058 | Preparado | Cialai Broto como terceira persona; execução em docs/broto/08-roteiro.md |
| 059 | Preparado | Identidade e pareamento próprios do Broto; execução em docs/broto/08-roteiro.md |
| 060 | Preparado | O hospedeiro não recebe ordens de um Broto; execução em docs/broto/08-roteiro.md |
| 061 | Preparado | Windows do Broto sem Authenticode; execução em docs/broto/08-roteiro.md |
| 062 | Preparado | Todo celular pareado comanda os Brotos; execução em docs/broto/08-roteiro.md |
| 063 | Preparado | Lista Brotos ligando e janela de acompanhamento; execução em docs/broto/08-roteiro.md |
| 064 | Preparado | Confirmação do Broto segura só a IA; a pessoa opera direto; execução em docs/broto/08-roteiro.md |
| 065 | Preparado | CLI e skill do hospedeiro; aceite integrado em BRO-022 |
| 066 | Preparado | Execução em fluxo e card IA por Broto; prova visual remota pendente |
| 067 | Preparado | Transferência por blocos com hash e acesso conforme os poderes da conta; prova remota pendente |
| 068 | Preparado | Aprovação global e liberação temporária em memória; aceite integrado pendente |
| 069 | Proposta | Lançador gráfico do Broto Windows aguarda escolha do usuário, sem implementação |
| 070 | Proposta | Espera por saída com fronteira de comando aguarda definição de contrato, sem filtro de eco |
| 071 | Preparado | Prévia Broto Windows e Linux autorizada junto do Cialai 0.5.0; publicação em validação |
| 074 | Implementado | Broto 0.1.2 publicado para Windows e Linux, com testes nativos, assinaturas, instaladores e espelho público verificados em BRO-023 |
| 075 | Implementado | Broto 0.1.3 publicado em 31/10/2026 com o serviço do Windows como LocalSystem, sem pedir senha; instalação, pareamento e comandos provados na VM |
| 076 | Preparado | Grafo com seis vistas, escopo do projeto inteiro, ligações lidas pelo Rust e cores por modo e paleta; testes e modo de demonstração passam, conferência no app empacotado na validação da 0.6.0 |
| 077 | Preparado | Broto pareado por QR lido pelo celular, com confirmação no celular e no Broto; testes locais passam e o onion temporário foi provado no Tor público, falta o pareamento com aparelhos |
| 078 | Preparado | Conexão do Android em segundo plano pelo serviço em primeiro plano, imagem da sessão nos avisos e barra fixa do terminal; testes locais e navegador passam, o serviço e o aviso de sessão em segundo plano provados no emulador Android em 15/11/2026, falta o aviso com a imagem e o anexo do iOS |
| 079 | Preparado | Retomada do Claude e do Codex pelo id de cada terminal nos três sistemas: CLI achado pelo PATH do agente, conta padrão do Claude sem variável, prompt ocioso do Windows, respostas do terminal fora da digitação e id anunciado pelo Codex ao fechar o app; testes e CI passam no macOS, no Windows e no Linux, e a retomada dos dois agentes foi provada no app do macOS com o PATH do Dock; falta conferir no Windows e no Linux reais |
| 080 | Preparado | O app do macOS pede a permissão de rede local para o anúncio mDNS, que o Broto pareado por QR e o celular usam na mesma rede; a recusa vira aviso e estado bloqueado; provado na cópia do app no macOS e no pareamento por QR com o Broto 0.2.0 numa VM Windows 11 com o firewall no perfil Público, achado pela rede local em dois segundos |
| 082 | Proposta | Vários terminais numa sessão, em abas, com chips no card; protótipo aprovado em 20/12/2026, sem implementação; execução nas tarefas ABA do roadmap, especificação no documento 18 |
| 083 | Proposta | QR do pareamento como link `https` que abre o app ou leva à loja; sem implementação; execução nas tarefas QRL do roadmap, especificação no documento 18 |
| 084 | Proposta | Som quando um terminal termina fora da vista, com opção em Preferências; no protótipo, sem implementação no app; execução nas tarefas ABA-10 e ABA-11, especificação no documento 18 |
| 085 | Proposta | Computador acordado enquanto um agente trabalha num terminal local; sem implementação; execução na tarefa ABA-20, especificação no documento 18 |
| 086 | Implementado | Trabalho do agente em segundo plano conta como trabalhando; publicado na 0.9.0 em 28/12/2026; tarefa ABA-23, especificação no documento 18 |
| 087 | Implementado | Executável do túnel ausente ou barrado diz o motivo e como resolver; publicado na 0.9.0 em 28/12/2026; tarefa SEG-1 |
| 088 | Preparado | Assinatura do Windows pela SignPath Foundation no lugar do Azure; aprovada em 28/12/2026, política no site e inscrição enviada no mesmo dia, com recebimento confirmado e análise pendente; tarefa SEG-3 |

## 001 Nome Cialai

Contexto: o pedido soletrou C-I-A-L-I-A, mas a pasta é `cialai-platform` e a marca em `ordinum-marketing` é `CIALAI`. Decisão: `Cialai`, bundle `br.com.ordinum.cialai`, esquema `cialai`. Alternativa: renomear pasta e marca para `Cialia`. Consequência: todos os identificadores, chaves e textos usam `cialai`.

## 002 Headscale auto hospedado como único caminho da v1

Contexto: um serviço hospedado pela Ordinum exigiria infraestrutura, custo e política de abuso, e a chave da API do Headscale é raiz do servidor inteiro. Decisão: auto hospedado com receita pronta; o app aceita qualquer URL; toda chamada administrativa passa por `ControlAdmin`. Alternativas: serviço da Ordinum como padrão; auto hospedado com serviço reservado para depois. Consequência: quem instala precisa de um servidor com IP público; a interface deixa um corretor entrar sem tocar no resto.

## 003 Primeira versão pública só com o estúdio completo

Contexto: publicar cedo com um núcleo menor ou esperar a paridade. Decisão: paridade total com o Control antes da primeira versão pública, em fases internas. Alternativas: núcleo com sessões, terminal, explorador e editor; mínimo com sessões e terminal. Consequência: lançamento mais tarde; nenhuma funcionalidade do Control fica de fora.

## 004 Licença Apache 2.0

Contexto: todas as dependências centrais são MIT, Apache 2.0 ou BSD. Decisão: Apache 2.0 com `NOTICE`. Alternativas: MIT; AGPL 3.0. Consequência: uso comercial por terceiros permitido; cláusula de patentes; cabeçalho `SPDX` nos arquivos novos.

## 005 Tauri 2 com Rust no desktop, reaproveitando o Control

Contexto: dez mil linhas de Rust testadas, `portable-pty` já multiplataforma, WKWebView e WebView2 dão apps pequenos. Decisão: mover `workspace/`, `bridge/`, `commands.rs`, `lib.rs`, `window.rs`, `prefs.rs`, `lifecycle.rs` e `diagnostics.rs` e adaptar por sistema. Alternativas: Electron; Go com WebView. Consequência: um backend por sistema em `procs`, `pty`, `watch` e `window`; macOS verbatim.

## 006 Expo com WebView no celular, reaproveitando `ios/app`

Contexto: a casca existe, tem 65 testes, ponte de mensagens e Face ID; o Advoris em Flutter é referência só de publicação. Decisão: Expo com módulo nativo do túnel e alvo Android novo. Alternativas: Flutter; Tauri iOS; telas nativas. Consequência: dev client obrigatório; uma casca, duas plataformas.

## 007 Página do celular servida pelo desktop pela borda do sidecar

Contexto: o protótipo serve a página pelo Node em `3710`; o Cialai não tem Node. Decisão: a borda Go serve o bundle empacotado como recurso do Tauri na porta 4740 da tailnet. Alternativas: página empacotada no app do celular; servidor estático em Rust na mesma porta da ponte. Consequência: interface e ponte sempre na mesma versão; a ponte fica só em loopback atrás do segredo da borda.

## 008 Um núcleo Go sobre `tsnet`, sidecar no desktop e `gomobile` nos celulares

Contexto: `tsnet` é o cliente Tailscale embutido em espaço de usuário, sem daemon; `gomobile` é o que o app Android oficial usa; ligar um arquivo C do Go ao Rust com MSVC no Windows é frágil. Decisão: `packages/tunnel-core` compilado como `cialai-tunnel` e como `.xcframework` e `.aar`. Alternativas: `libtailscale` em C no Rust; cliente Tailscale do sistema com `tailscale serve`. Consequência: protocolo JSON por stdio entre Rust e sidecar; artefatos móveis gerados pelo CI.

## 009 Proxy HTTP em loopback com porta fixa e cookie de nonce

Contexto: um encaminhador TCP bruto em porta aleatória trocaria a origem da página a cada abertura, não injetaria credencial e não barraria apps locais nem páginas de terceiros. Decisão: `httputil.ReverseProxy` em `127.0.0.1:47400`, nonce em `?k=`, cookie `HttpOnly` e `SameSite=Strict`, `Origin` obrigatório em upgrades, prazo de 60 s. Consequência: `localStorage` da página sobrevive; WebSocket passa como cano de bytes depois do upgrade.

## 010 Autenticação na borda Go dos dois lados, token nunca na página

Contexto: a proposta inicial validava o segredo de pareamento no `hello` da página e devolvia o token para a casca guardar; XSS na página roubaria o token. Decisão: o núcleo Go do celular faz `POST /pair` e injeta `Authorization: Bearer` no upgrade; a borda valida token e `WhoIs`; a ponte exige `X-Cialai-Proxy-Secret` por abertura do app. Alternativa: token no `hello`. Consequência: a mudança em Rust fica restrita ao handshake; o pareamento inteiro é um pacote Go testável sozinho; `welcome` responde `auth: "device"`.

## 011 Um usuário do Headscale por pessoa, sem tags, política com `autogroup:self`

Contexto: tags saem de `autogroup:self` e exporiam todo desktop a todo celular; usuário por desktop obrigaria um celular a duas identidades. Decisão: usuário por pessoa, nós sem tag, grant de `autogroup:member` para `autogroup:self` em `tcp:4740`, `policy.mode: file`. Consequência: segundo desktop entra no mesmo usuário; desktops compartilhados entre pessoas por grants explícitos.

## 012 QR como texto puro lido pelo leitor do app

Contexto: outro app pode tomar um esquema de URL no Android e o payload é uma credencial. Decisão: `CIALAI1.<base64url>` lido por `expo-camera`, com opção de colar. Alternativa: deep link `cialai://pair`. Consequência: deep links por App Links e Universal Links ficam para depois; o esquema `cialai` fica reservado.

## 013 Sem fallback por TailscaleKit

Contexto: TailscaleKit é o mesmo código Go do `tsnet` atrás de Swift e carrega os mesmos riscos; a correção do `os.Executable()` no iOS foi reportada como feita upstream. Decisão: o único plano B é o app oficial da Tailscale com servidor de coordenação próprio, documentado como modo manual. Consequência: a borda aceita o token como subprotocolo para esse modo e para desenvolvimento.

## 014 Conformidade de exportação verdadeira

Contexto: o protótipo declara `usesNonExemptEncryption: false`; embutir WireGuard torna isso falso. Decisão: verdadeiro, com algoritmos padrão, isenção de mercado de massa e relatório anual, confirmado com o jurídico. Consequência: o `ITSAppUsesNonExemptEncryption` fixo do Advoris não se aplica.

Atualização em 14/09/2026, tomada na execução noturna e pendente de confirmação do usuário e do jurídico. O primeiro envio ao App Store Connect foi recusado com o erro 90592: com `ITSAppUsesNonExemptEncryption` verdadeiro a Apple exige `ITSEncryptionExportComplianceCode`, que só nasce de uma declaração aprovada. A API recusou criar a declaração com a mensagem de que ela só existe para criptografia proprietária ou para criptografia de terceiros com distribuição na França. Pela tabela da Apple, algoritmos padrão fora da App Store da França não exigem documento, e a orientação para esse caso é declarar `ITSAppUsesNonExemptEncryption` falso, que no vocabulário da Apple significa isento de documentação. O app passou a declarar falso. Continuam valendo o enquadramento em mercado de massa e o relatório anual de autoclassificação, que não dependem do Info.plist. Antes de distribuir na França, a conta precisa enviar a declaração francesa de criptografia, criar a declaração no App Store Connect com `availableOnFrenchStore` verdadeiro, voltar o Info.plist para verdadeiro e incluir o código aprovado.

Nota em 15/09/2026, da tarefa CON-050 e pendente da mesma confirmação jurídica. O app iOS passa a embutir o Tor em processo pelo Tor.framework 409.11.2, com tor 0.4.9.11 e OpenSSL 3.6.3. O Tor é software aberto e publicamente disponível e usa só algoritmos padrão e publicados, como TLS 1.2 e 1.3, AES, RSA, Curve25519, Ed25519 e as famílias SHA, pela OpenSSL e pelo próprio código aberto do Tor, sem criptografia proprietária. O enquadramento acima não muda: algoritmos padrão fora da App Store da França, `ITSAppUsesNonExemptEncryption` falso, mercado de massa e relatório anual, e a conclusão jurídica continua pendente. Precedente registrado: o Onion Browser, navegador que embute o Tor pelo mesmo Tor.framework, é distribuído na App Store há anos. O precedente mostra que a revisão da Apple aceita app com Tor embutido; ele não prova como aquele app declarou a conformidade de exportação e não substitui a confirmação jurídica.

## 015 Marca Cialai no acento, sidebar e ícones; paleta das sessões e ANSI preservados

Contexto: o usuário apontou a identidade visual da louva-a-deus orquídea; o tema do terminal do Control pinta o ANSI azul com o acento. Decisão: acento magenta e gradiente rosa e ameixa; azul do terminal fixo nos valores do tom `azul`; dezoito cores das sessões intocadas. Consequência: `brand.css` redefine só marca e acento; `theme.js` ganha a regra do azul.

## 016 GitHub Actions para o desktop e Codemagic para os celulares

Contexto: o plano do Codemagic da Ordinum só tem `mac_mini_m2`; o repositório é público. Decisão: Actions com `tauri-action` para desktop, túnel e interface; Codemagic com os workflows do Control e do Advoris para as lojas. Consequência: dois sistemas de CI, cada um no seu padrão já conhecido.

## 017 Documentação de planejamento em português, porta de entrada em inglês

Contexto: a equipe escreve em português; um produto open source precisa de inglês na porta de entrada. Decisão: estes documentos em português; README, CONTRIBUTING e textos de loja em inglês na Fase 7, com tradução da interface preparada na Fase 6. Consequência: chaves de texto no `packages/ui` e no celular.

## 018 Tokens `--mac-*` mantidos na primeira rodada

Contexto: 243 usos só em `Terminais.css`. Decisão: manter os nomes e trocar só os valores de marca; renomear para `--ui-*` como tarefa opcional da Fase 6. Consequência: CSS do estúdio move sem edição.

## 019 Esquema Ctrl Shift no Linux e no Windows com o terminal em foco

Contexto: no macOS ⌘ nunca chega ao shell; no Linux e no Windows Ctrl T, Ctrl W e Ctrl C são teclas do shell. Decisão: a convenção do Windows Terminal e do GNOME Terminal, com Ctrl simples valendo fora do terminal; sem menubar nativa fora do macOS. Consequência: `lib/keys.js` concentra os atalhos e as etiquetas.

## 020 `mobile_files` só Unix e arraste para fora só macOS na primeira rodada

Contexto: `mobile_files.rs` usa `openat` com `O_NOFOLLOW` e `nlink`; `dragout.rs` usa `NSDraggingSession`. Decisão: Windows devolve `indisponível` nas leituras do celular e o stub do arraste continua até a Fase 6. Consequência: no Windows o celular vê os terminais mas não os arquivos até a Fase 6.

Atualização em 14/09/2026: a tarefa 6.4 ligou no Windows o backend Win32, que abre cada alvo sem seguir reparse points, confere o caminho final do handle dentro da raiz e recusa hard links, com testes na suíte Rust. O arraste para fora continua só no macOS.

## 021 Extração a partir do working tree do Control

Contexto: oito arquivos do Control estão modificados sem commit, incluindo `browser.rs`, `office.rs`, `prefs.rs` e `runtime.js`. Decisão: extrair do working tree e pedir ao usuário o commit antes da Fase 1. Consequência: a origem de cada arquivo fica rastreável por commit.

## 022 Toolchain Go corrigida na execução

Data: 12/09/2026. Contexto: o planejamento fixava Go 1.24 com `tailscale.com` 1.102.0, mas o [go.mod oficial dessa versão](https://github.com/tailscale/tailscale/blob/v1.102.0/go.mod) exige Go 1.26.5. Decisão: manter o cliente planejado e usar Go 1.26.5 no módulo e no CI. Alternativa: reduzir a versão do cliente e repetir a análise de compatibilidade. Consequência: o Go global 1.26.3 baixa automaticamente a toolchain 1.26.5 quando `GOTOOLCHAIN=auto`; nenhum Go global foi substituído.

## 023 Fundação separada do aceite do produto

Data: 12/09/2026. Contexto: os spikes exigem aparelhos reais, Xcode, assinatura e revisão externa antes da extração. Decisão: criar workspaces mínimos e experimentos explícitos em `packages/tunnel-core/spikes`, com CI da fundação sem simular testes de produto inexistentes. Consequência: `npm test` aprovado nesta etapa não representa paridade com Control. O resultado de cada spike e suas limitações fica no registro de progresso.

## 024 Inventário verificável da origem antes do commit

Data: 12/09/2026. Contexto: os oito arquivos do Control continuam modificados e a origem é somente leitura. Decisão: guardar o commit base e SHA-256 de cada arquivo modificado num inventário interno, conferíveis por `npm run check:source`. Consequência: alterações posteriores são detectáveis sem copiar conteúdo privado ou modificar o Control. O inventário não substitui o commit solicitado em 0.2 nem cobre todos os arquivos da futura extração.

## 025 Resultado local do spike 3

Data: 12/09/2026. Resultado: política `autogroup:member` para `autogroup:self` em TCP 4740 aprovada localmente com Headscale 0.29.3 e tsnet 1.102.0. Mesmo usuário conectou, outro usuário e a porta 4741 foram bloqueados, peers ficaram ocultos, chave expirou por id e expiração do nó pôde ser desabilitada. A API não alterou a política em modo arquivo. Decisão: manter a política planejada, sem recorrer a grants explícitos por usuário.

Correção de contrato: `POST /api/v1/node/{id}/expire` recebe `expiry` e `disableExpiry` como parâmetros de URL, conforme o [contrato REST oficial](https://github.com/juanfont/headscale/blob/v0.29.3/proto/headscale/v1/headscale.proto) e a execução real. Corpo JSON não é o transporte desses campos. A atualização da política em modo arquivo retorna HTTP 500 com mensagem de desativação nesta versão. O teste verifica a mensagem e a preservação do conteúdo.

Limites: Docker local em macOS arm64, controle HTTP em loopback e DERP local de teste com certificado fixado por SHA-256. A tentativa sem relé funcional não conectou neste ambiente. Não aprova TLS de produção, DERP embutido do Headscale, LTE ou aparelhos. A suíte ampliada, incluindo persistência do módulo móvel experimental, passou em 35,830 s.

## 026 Estado dos demais spikes ao passar o contexto

Data: 12/09/2026. Spike 1 parcialmente preparado: API Go experimental, interfaces Java e Objective-C geradas por gobind e scripts de build. A API foi exercitada no desktop com eco e reabertura usando a mesma identidade. `Up` termina antes de o mapa de peers necessariamente estar disponível, então o experimento espera o peer dentro do prazo do teste de eco. Isso não substitui execução nativa.

Spikes 1 e 2 sem aceite em aparelhos. Spikes 4 e 5 sem WebView nativo validado. Spike 6 sem submissão ou revisão externa. Spike 7 sem instaladores assinados e notarização. Spike 8 sem proxy completo e sem soak de 24 horas. Nenhuma alternativa de produto foi escolhida por falta de ferramentas ou aparelhos. A Fase 0 permanece aberta e a extração não começou.

## 027 Início antecipado da Fase 1 autorizado

Data: 12/09/2026. Contexto: a Fase 0 continua aberta por depender de aparelhos, toolchains móveis, contas e ensaios externos. O usuário autorizou avançar para a próxima etapa. Decisão: iniciar a Fase 1 e preservar cada pendência da Fase 0 como não aprovada. Consequência: tarefas locais independentes podem avançar, mas nenhuma evidência do desktop substitui aceite móvel, assinatura, loja ou soak.

## 028 Vite atualizado após auditoria

Data: 12/09/2026. Contexto: Vite 5.4.8, herdado do protótipo, produziu uma vulnerabilidade alta e uma moderada no `npm audit`, ambas ligadas ao servidor de desenvolvimento. Decisão: usar Vite 7.3.6 e plugin React 5.2.0, mantendo React 18.3.1 e o alvo Safari 16. Alternativa: permanecer no Vite 5 com risco conhecido ou aplicar uma correção que ainda deixava alertas posteriores. Consequência: a tarefa 1.3 deve portar e executar todos os checks de navegador para detectar incompatibilidades com a versão nova. A auditoria ficou limpa nesta fundação.

## 029 Marca usada como ícone provisório

Data: 12/09/2026. Contexto: a tarefa 1.1 precisava de ícones e a marca Cialai já existe no repositório de marketing. A imagem `cialai-mantis-v4-1-head.png` contém JPEG apesar da extensão. Decisão: copiar como fonte, converter para PNG verdadeiro e gerar os formatos pelo Tauri. Consequência: os ícones permitem builds nos três sistemas, mas continuam provisórios até a tarefa 1.7 conferir margens, legibilidade e capturas.

## 030 Aceite Rust pela suíte elegível, não por contagem congelada

Data: 12/09/2026. Contexto: o planejamento registrava 137 testes Rust, mas a origem conferida contém 138 casos no `HEAD` e quatro adicionados no working tree preservado, totalizando 142. Stack, reuniões e VPN concentram 28 desses casos e saem do produto; o recorte elegível contém 114. Decisão: aceitar a extração por zero falhas na suíte elegível e por justificativa explícita dos ignores, mantendo a contagem real como evidência em vez de criar testes artificiais para alcançar 137. Consequência: a tarefa 1.2 compila 120 casos depois de seis testes novos dos contratos Cialai; 118 passaram e dois ensaios externos herdados ficaram ignorados. As contagens crescerão com os backends por sistema e não serão tratadas como interface estável.

## 031 SheetJS oficial e ferramentas de teste sem alertas conhecidos

Data: 12/09/2026. Contexto: a extração do visualizador de planilhas trouxe `xlsx@0.18.5` do registry npm, que a auditoria marcou com prototype pollution e ReDoS, sem correção disponível naquele registry. A documentação oficial informa que o CDN do SheetJS é a fonte autoritativa e oferece `xlsx@0.20.3` como tarball para npm. O `esbuild@0.21.5` herdado pelos checks também tinha um alerta moderado no servidor de desenvolvimento. Decisão: fixar `xlsx` no tarball oficial `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` e `esbuild` em 0.28.2. Consequência: `npm audit --audit-level=moderate` volta a zero alertas; o lockfile depende do CDN oficial do SheetJS e builds offline exigem o cache npm, condição a rever se o pacote for vendorizado.

## 032 Build móvel no Codemagic absorve os spikes móveis restantes

Data: 13/09/2026. Contexto: os spikes 1, 2, 4, 5 e 6 permanecem sem execução real por falta de Xcode completo, SDK Android, aparelhos, credenciais e distribuição externa neste host. Criar hosts descartáveis separados repetiria a integração que os aplicativos finais e seus pipelines precisam provar. Decisão: os builds móveis do Codemagic serão o ponto único de compilação, assinatura e distribuição que absorve esses cinco spikes. A geração real de XCFramework e AAR cobre a parte de build do spike 1; builds internos instalados em iPhone e Android cobrem as transições do spike 2 e os proxies WebView dos spikes 4 e 5; o build iOS final distribuído a um grupo externo do TestFlight executa o spike 6. Os workflows previstos continuam `ios-testflight`, `ios-archive` e `android-play`, com a geração dos artefatos Go como dependência anterior do mesmo fluxo.

Limite da decisão: Codemagic produzir um artefato verde não aprova comportamento em aparelho. Cada spike só muda para aprovado com logs e medições do roteiro correspondente em iPhone ou Android real; o spike 6 exige distribuição externa e retorno da revisão. Até essas execuções existirem, a decisão consolida o caminho de execução, não o resultado.

## 033 Soak curto orienta o proxy, mas não substitui 24 horas

Data: 13/09/2026. Resultado observado: o proxy real em loopback manteve oito WebSockets por 1.800,064 segundos. Depois do aquecimento, foram 180 rajadas de 50 MiB, compostas por 9.000 quadros de 1 MiB e 9.437.184.000 bytes enviados e ecoados. Não houve desconexão atribuída ao proxy nem erro inesperado do backend. O RSS foi de 49.299.456 a 62.767.104 bytes, com pico de 63.569.920 e crescimento final de 13.467.648; o heap foi de 2.459.656 a 1.673.648 bytes, com pico de 2.720.568.

Decisão: conservar a carga como suíte opt-in configurável, com padrão de 24 horas, e usar o ensaio de 30 minutos apenas como regressão local. Alternativa rejeitada: aceitar o spike 8 pela execução curta e pelo heap sem crescimento. Consequência: o resultado reduz o risco imediato e fornece uma linha de base, mas o aceite continua condicionado a `CIALAI_SOAK_DURATION=24h` sem desconexões e com memória estabilizada.

## 034 Dependências externas permanecem critérios de aceite explícitos

Data: 13/09/2026. Decisão: registrar separadamente tudo que a árvore local não consegue provar. O fluxo móvel depende do repositório conectado ao Codemagic, máquinas `mac_mini_m2`, App Store Connect com o app Cialai e API key, identidade e perfis de assinatura, grupo externo do TestFlight, conta e app no Google Play, service account, SDK e NDK compatíveis e ao menos um iPhone e um Android físicos. Os roteiros de rede dependem ainda de Headscale acessível por TLS válido, DERP funcional e redes Wi-Fi e LTE reais. App Review, revisão jurídica de exportação e contas de loja são decisões externas à compilação.

Para a matriz desktop, Linux depende de espaço local acima de 5 GiB ou runner Ubuntu 22.04 equivalente; Windows depende de runner Windows ou `cargo-xwin`, WebView2, LibreOffice e validação real das APIs de arquivos. Decisão consequente: CI, mocks, checks estruturais e código preparado não serão promovidos a comportamento verificado. Cada dependência permanece pendente no handoff até existir artefato, log ou medição da plataforma correspondente.

## 035 Interface em português do Brasil, inglês e espanhol neutro

Data: 13/09/2026. Contexto: a tarefa 6.6 previa preparar a tradução para inglês, mas a interface precisa atender também usuários de língua espanhola sem fragmentar o produto por região. Decisão: adotar português do Brasil como idioma padrão e fallback, com inglês e espanhol neutro como alternativas. Variações regionais de inglês e espanhol são normalizadas para os respectivos idiomas. O primeiro uso segue o idioma do sistema quando compatível. A escolha fica no Secure Store da casca móvel e no armazenamento local das interfaces web e desktop. Cialai, Headscale, Claude Code e Codex conservam seus nomes.

Alternativa rejeitada: dicionários próprios no Rust, no Expo e nos checks, mantidos à mão, porque divergiriam a cada texto novo.

Consequência: `@cialai/i18n` é a fonte única, com dicionários separados por idioma e área e a mesma API pública. O núcleo Rust embute o catálogo das chaves `native.*` gerado por `tools/i18n/native-catalog.mjs` e segue o idioma enviado pela interface, que fica gravado para o menu de início e a confirmação de saída da próxima abertura. O app móvel gera os textos de permissão por idioma pelo campo `locales` do Expo e declara as mesmas línguas no Android por `localeConfig`. `check:i18n` exige as três línguas com as mesmas chaves, valores e placeholders, confere os valores de cada chamada e rejeita textos literais e chaves sem uso; `check:native-i18n` confere o catálogo gerado e as chamadas do Rust. Erros do sidecar e do supervisor com código estável são traduzidos na interface desktop, e erros do protocolo trazem código para a interface traduzir. Mensagens detalhadas criadas pelo computador seguem o idioma escolhido no computador, inclusive quando chegam ao celular. Textos de lojas e políticas em espanhol ficam fora desta decisão e continuam pendentes.

## 036 Primeira submissão às lojas sem ambiente dedicado de revisão

Data: 16/09/2026. Contexto: a ficha das duas lojas estava pronta em pt-BR e o `docs/review/desktop-demo-runbook.md` previa um computador dedicado, acordado e alcançável, para o revisor pareá-lo. Montar esse ambiente é trabalho do responsável e não estava feito. O Cialai se encaixa em três critérios de app restrito do Google: código QR, biometria e ação em outro aparelho.

Decisão: declarar o acesso como restrito nas duas lojas, informar que não existe credencial e instruir o revisor a instalar o app desktop gratuito e parear por conta própria. A App Store recebeu a versão longa dessas instruções no campo de notas; o Google Play recebeu a mesma substância aparada para os 500 caracteres do campo.

Alternativa rejeitada: adiar a submissão até o ambiente dedicado existir.

Consequência: as duas submissões entraram em revisão em 16/09/2026, App Store com a 0.2.2 build 5 e Google Play com a ficha mais dez declarações, tendo a 0.2.2 `versionCode` 15 na faixa interna. Este é o maior risco de rejeição das duas, porque o revisor pode não conseguir ver o terminal funcionando. Se a rejeição vier por acesso, o caminho é o runbook, que continua íntegro no repositório.

Duas respostas ficaram como julgamento e merecem revisão se a classificação for contestada. No questionário da IARC, conteúdo online foi respondido como ausente, tratando o Cialai como app de acesso remoto à máquina do próprio usuário, no mesmo critério de clientes de terminal e desktop remoto. Na Apple, acesso irrestrito à web foi respondido como falso, com apoio no `webview.test.ts`, que trava a WebView em uma origem loopback única e não abre navegação externa. As duas lojas devolveram classificação livre.

Palavras chave da App Store foram escolhidas junto com a categoria, sem medição de desempenho na busca, e estão registradas em `docs/stores/listing-pt-BR.md`.

## 037 Tela inicial do app como hub e destino do voltar

Data: 16/09/2026. Contexto: a raiz do app era a lista de computadores, o app abria direto no WebView do terminal, Ajustes era um link de texto no canto da lista e Vincular ficava no fim da rolagem. Sair do terminal fechava o proxy e a conexão inteira, então não existia ir a um hub e voltar barato. Não havia ícones no app.

Decisão: a casca ganha o estado `home` em `src/state/machine.ts` e a tela `src/screens/Home.tsx`, com título grande, o card Continuar com o último computador, o ponto de estado e o chip de transporte, e quatro cards de altura mínima 92: Computadores com a contagem, Vincular, Terminal e Ajustes. Todos os botões de volta apontam para o início com o rótulo Início: barra do terminal, botão Voltar do Android na lista de sessões, Ajustes, Sem conexão, Vincular e um voltar novo na lista de computadores. A tela sem conexão oferece Início e os atalhos Computadores, Ajustes e Vincular.

Abertura do app: começa no início só quando não há `lastDesktopId` ou quando a última conexão falhou, marca gravada no Secure Store em `cialai.lastConnectionFailed` sempre que a casca vai para a tela sem conexão e apagada quando o proxy abre. Nos demais casos abre direto no terminal, porque é onde a pessoa quer chegar e `App.test.js` espera o WebView na abertura. Depois do pareamento o app segue para o terminal, como antes.

Ir ao início não derruba a conexão: `App.tsx` guarda o proxy por `HOME_PROXY_GRACE_MS`, 90 segundos, e um temporizador chama `closeDesktop` se a pessoa não voltar. Voltar ao terminal dentro do prazo refaz `Connect` e `OpenDesktop` e o núcleo devolve a mesma URL, porta e nonce, então a página recarrega com o cookie que já tem e sem novo pareamento do proxy. Abrir outro computador fecha o proxy guardado na hora. O card Continuar mostra Desconectar enquanto o proxy está guardado, que é o encerramento explícito.

Ícones: glifos simples desenhados só com `View` no acento da paleta, em `Home.tsx`, para monitor, código QR, janela de terminal e controles. Alternativa rejeitada: uma dependência de ícones, porque o app não tinha nenhuma e quatro glifos não justificam uma biblioteca nem o peso no build nativo.

Consequência: `docs/arquitetura/05-mobile.md` e os roteiros de teste citam o início como raiz da navegação; a chave `mobile.offline.switchDesktop` e as chaves `mobile.shell.desktops` e `mobile.shell.showDesktops` saem dos dicionários, e as chaves `mobile.home.*`, `mobile.loading.detail` e o novo valor de `mobile.pair.back` entram nos três idiomas. Capturas antes e depois em `docs/evidence/` continuam pendentes até existir aparelho ou simulador com o build.

## 038 O computador é a fonte única do estado de atividade da sessão

Data: 18/09/2026. Contexto: o card lia dois fatos de processo, existe processo em primeiro plano e chegou byte nos últimos 1500 ms pelo relógio local de cada cliente. Para um agente interativo esses fatos dizem o contrário do que a pessoa lê: o `claude` continua em primeiro plano depois de entregar a resposta, então as barras animavam do início até o `/exit`, e uma sessão `ssh` parada ou um REPL do `python` no prompt apareciam como Processo em execução. Depois de perder e recuperar a conexão o card continuava animando, porque a evidência de atividade era a de antes da queda, e a lista dizia Sessão desconectada para terminais vivos no computador enquanto cada um não fosse aberto.

Decisão: o computador passa a publicar o estado. `SessionMetrics` ganha `agentTurn`, lido dos arquivos que o próprio agente grava, e `outputAgeMs`, medido no relógio do computador. Os leitores puros saem da Barra de IA para `workspace/agent_state.rs`, e a Barra de IA passa a reexportá-los, então anel e card leem a mesma coisa. Na interface, `deriveActivity` em `packages/ui/src/terminals/activity-state.js` é a única função que decide rótulo, tom e animação, e o card, o cabeçalho do computador e o cabeçalho do celular usam o mesmo componente de indicador. Quando o turno do agente existe, ele decide sozinho; sem ele valem saída recente e CPU acima do piso. Silêncio nunca vira concluído e, sem amostra nova desde a conexão atual, nada anima. Métricas passam a valer para toda sessão com PTY vivo segundo `pty_list`, anexada ou estacionada, então a lista se corrige sem reanexar e sem repetir o replay.

Alternativa rejeitada: manter a inferência no cliente e apenas alargar a janela de saída. Ela não distingue um agente que terminou de um comando longo e quieto, e continuaria discordando entre computador e celular por usar dois relógios.

Consequência: as chaves `terminal.session.receivingOutput`, `terminal.session.processRunning`, `terminal.session.processStopped` e `terminal.session.ready` saem dos três dicionários e entram as oito chaves `terminal.session.activity.*`. O cabeçalho do terminal no celular ganha o indicador que não tinha. `packages/ui/scripts/tests/terminal-activity-state.test.cjs` cobre cada linha da tabela de estados, `packages/ui/scripts/check-session-card.mjs` confere o card real e `packages/ui/scripts/check-terminal-sync.mjs` cobre a queda e a volta da ponte com uma sessão selecionada e uma estacionada. A matriz manual no macOS, a conferência em aparelho e as capturas de evidência continuam pendentes.

## 039 Inserir e Enviar como ações separadas na caixa de texto do celular

Data: 18/09/2026. Contexto: digitar direto no terminal pelo celular é desconfortável e um Enter sem querer executa o que ainda estava sendo escrito. A página do celular não tinha compositor nem caixa de várias linhas: existiam a fileira de nove teclas, o botão Colar e a pílula de voltar ao fim. Também não estava claro se uma caixa de texto deveria entregar o conteúdo já executando ou apenas escrevendo.

Decisão: a caixa mora na página, em `packages/ui/src/terminals/ui/PhoneComposer.jsx`, e usa um `textarea` do próprio aparelho, que traz teclado, seleção, copiar e colar, autocorreção e o ditado do sistema sem nenhuma dependência nova. Duas ações separadas: Inserir escreve o texto e para ali; Enviar escreve o texto e, só depois de confirmada a escrita, manda o Enter numa segunda escrita. Dentro da caixa, Enter sempre quebra linha. A entrega passa pelo `paste` do xterm, que respeita a colagem entre colchetes e converte as quebras de linha, e um texto de várias linhas indo para um programa sem esse modo pede uma segunda confirmação, porque cada quebra executaria a linha anterior.

Alternativa rejeitada: uma ação única que sempre envia. Ela reintroduz exatamente o acidente que motivou o pedido, e não existe forma de revisar o texto no terminal depois que ele chega lá.

Consequência: a caixa chega ao celular com uma versão nova do desktop, sem build nativo e sem revisão de loja, porque a página é servida pelo computador. `submitText` e `bracketedPaste` entram em `runtime.js`, `writeTerminal` passa a devolver a promessa da escrita e a guardar em `session.lastWrite`, e a fileira de teclas continua igual. As chaves `terminal.phone.composer.*` entram nos três idiomas. `packages/ui/scripts/check-submit-text.mjs` exercita a entrega com o xterm de verdade e `check-phone-composer.mjs` cobre a caixa, o aviso de várias linhas e o rascunho por sessão. A conferência em aparelho continua pendente. Esta decisão é também o pré-requisito do ditado por voz, que entregará o texto transcrito nesta mesma caixa.

## 040 Apresentação do card no Rust e navegação de pastas por nome

Data: 18/09/2026. Contexto: as ações de terminal do computador não existiam no celular, porque o card no modo toque desligava menu de contexto, arraste, duplo clique e o botão de três pontos. Duas coisas impediam simplesmente ligá las. A apresentação do card era publicada só pelo computador e guardada em memória no Rust, então um nome dado pelo celular seria apagado pelo próximo `persist` do computador. E o seletor de pasta listava só as subpastas de primeiro nível de cada raiz de projeto: com a raiz apontando para Documentos, não havia como abrir uma sessão na própria Documentos nem subir um nível, que foi o caso relatado.

Decisão: o Rust passa a ser a fonte de verdade da apresentação, com uma `revision` atribuída a cada gravação. Quem grava recebe a revisão nova; quem lê adota a apresentação quando a revisão recebida é maior que a conhecida. `pty_presentation` entra na lista da ponte com nível de sessão, porque é apresentação de card e não toca em processo nenhum. Para a navegação entra um comando novo, `list_dirs`, que devolve o caminho normalizado, o pai quando permitido, as subpastas e a marca de truncado, com teto de 200. Os limites são do servidor: a árvore da pasta pessoal, as raízes de projeto e, no macOS, `/Volumes`; no Windows, as unidades montadas. Pasta oculta, nome com cara de segredo e link simbólico ficam de fora, e `..`, caminho relativo e caminho fora dos limites são recusados. Só nome de pasta sai daqui, nunca conteúdo de arquivo.

Alternativa rejeitada: deixar o celular publicar a apresentação sem revisão e resolver a disputa por quem escreveu por último no relógio. Os dois relógios não concordam, e o resultado seria o nome piscando entre as duas formas.

Consequência: o celular ganha o botão de três pontos com alvo de 44 px, o toque longo de 500 ms e a folha de ações com renomear, subtítulo, cor, fixar, mover, nova sessão nesta pasta, alterar pasta, copiar caminho, reiniciar e encerrar. O cabeçalho do terminal aberto usa o mesmo menu. O seletor passa a oferecer cada raiz e o modo navegar, nos dois lados. Listar nomes de pasta não amplia o que o celular alcança, porque ele já podia abrir um shell em qualquer pasta por `pty_spawn`; o limite existe para o seletor não virar um explorador do disco inteiro. `tools/check/desktop-extraction.mjs` passou a exigir que todo comando liberado na ponte tenha braço no despacho e nível em `sensitive.js`, nos dois sentidos. A conferência em aparelho continua pendente.

## 041 O app móvel abre sempre no início

Data: 18/09/2026. Contexto: a decisão 037 fez do início um hub, mas manteve a abertura condicional: sem `lastDesktopId` ou com a marca `cialai.lastConnectionFailed` o app começava no início, e nos demais casos ia direto ao terminal. Isso deixava a abertura imprevisível, montava a WebView e abria a conexão antes de qualquer toque, e escondia Computadores, Vincular e Ajustes atrás de um voltar.

Decisão: com pelo menos um computador vinculado, o app despacha sempre `show-home`. Sem computador nenhum continua indo para o pareamento, e depois de parear continua indo ao terminal. A marca `cialai.lastConnectionFailed` perde a função e é apagada do Secure Store uma vez, junto com `rememberLastConnection` e as chamadas dela. Este trecho substitui Abertura do app da decisão 037; o resto da 037 continua valendo.

Alternativa rejeitada: manter a abertura condicional e só melhorar o caminho de volta. Ela não resolve a imprevisibilidade, que é o incômodo relatado, e mantém a conexão sendo aberta sem a pessoa pedir.

Consequência: nenhuma conexão é aberta antes do toque em Continuar, o que também economiza bateria e tráfego quando o app é aberto por engano. `App.test.js` ganhou um auxiliar que toca em Continuar antes de esperar a WebView, mais dois casos: a abertura no início com o último computador saudável e sem WebView montada, e a limpeza única da marca antiga. `05-mobile.md` acompanha. A conferência em aparelho continua pendente.

## 042 Troca de conta dos agentes por escolha de pasta

Data: 18/09/2026. Contexto: quando o limite de uma conta é atingido, a única saída era abrir um terminal e exportar `CODEX_HOME` ou `CLAUDE_CONFIG_DIR` na mão. Esta máquina tem cinco pastas do Codex e sete do Claude, e nada na interface dizia qual delas cada sessão estava usando nem permitia trocar. O Codex CLI também não tem troca de conta embutida, e trocar o `auth.json` com uma sessão rodando arrisca a renovação de token gravar no perfil errado.

Decisão: o Cialai escolhe qual pasta o agente vai usar e nada além disso. Nunca move `auth.json`, nunca copia credencial e nunca lê o conteúdo de um arquivo de credencial. A conta ativa de cada agente vira a preferência `agents.activeProfile`, e um terminal novo nasce com as variáveis dela, aplicadas no Rust depois da limpeza de marcadores herdados. Conta padrão ativa remove as variáveis; uma nomeada as define. O cliente nunca envia variável nem caminho: manda o id do perfil, e o servidor resolve a pasta a partir da própria pasta pessoal e confere os marcadores. Um terminal já aberto não muda de ambiente; para ele existe a ação Abrir o agente neste perfil, que digita a linha montada por `resume::launch_command`, com a mesma citação por sabor de shell da retomada, e só com o shell no prompt. Uma tarefa em execução continua na conta em que começou.

Alternativa rejeitada: trocar o `auth.json` de lugar para o agente usar sempre a mesma pasta. Além de mexer em credencial, ela corrompe o perfil quando uma renovação de token chega no meio da troca.

Consequência: entram quatro comandos, `agent_profiles` como `read`, `agent_profile_select` e `agent_profile_create` como `session` e `pty_launch_agent` como `terminal`. `AgentProfileView` não carrega `accountKey`, token nem caminho de credencial, e um teste afirma exatamente o conjunto de campos que ela leva. Criar perfil cria a pasta vazia com permissão 0700 e abre um terminal já nela, onde o login é feito pelo próprio CLI; até os marcadores aparecerem, a conta fica listada como aguardando login. O card continua mostrando o perfil lido do processo real, então um arquivo de inicialização do shell que exporte a variável vence o valor injetado e o card mostra a verdade. A conferência com contas de teste de cada agente e no aparelho continua pendente, e o login do Codex pode depender de navegador no próprio computador.

## 043 Grafo da documentação numa aba do estúdio

Data: 19/09/2026. Contexto: um projeto com mil pastas e documentação espalhada em dez áreas não cabe na cabeça de ninguém pelo explorador, que mostra uma pasta por vez e não diz onde a documentação está. O Ordinum Control, o protótipo interno de onde este estúdio foi extraído, resolveu isso com um grafo de forças e o recurso ficou bom o bastante para virar produto.

Decisão: o grafo vem para o Cialai inteiro, com a mesma experiência. Mora numa aba virtual da área central, no molde do Dev Browser, e não numa janela nem numa seção da casca. Os nós são a união dos Markdown com seus ancestrais até a raiz: ramo que não leva a nenhum `.md` fica fora. A varredura é do Rust, em `workspace/docgraph.rs`, por caminhos e metadados, sem abrir arquivo nenhum; a hierarquia podada é montada na interface por função pura. O motor é o `d3-force` sobre canvas, carregado por `import()` só quando o painel monta, e a câmera veio do mapa do protótipo.

Alternativa rejeitada: ler os links entre os Markdown e desenhar o grafo de referências. Ela responde outra pergunta, exige abrir todo arquivo e não mostra onde a documentação mora. Ficou no roadmap, por cima da hierarquia física.

Consequência: entram dois comandos locais, `docgraph_scan` e `docgraph_cancel`, que **não** são liberados na ponte: o grafo é do computador, como o editor e o Dev Browser. `.gitignore` não é aplicado, porque os projetos da casa guardam documentação legítima fora do Git, como `_INTERNO_ORDINUM/`. Pasta simbólica nunca é percorrida, o que também elimina ciclos, e uma varredura parcial nunca se passa por completa. A `files.rs` abriu `SKIP_DIRS`, `is_noise`, `absolute` e os construtores de `FsError` para o módulo novo, sem refatorar o `build_index`. O `runtime.js` ganhou `watchPathAs` com dono, para o explorador não soltar um observador que o grafo ainda usa. São 107 chaves `terminal.docgraph.*` nos três idiomas, 24 testes do Rust e 29 verificações em `check-docgraph.mjs`. O documento canônico é `docs/arquitetura/16-grafo-da-documentacao.md`.

## 044 Comando cialai instalado pelo app, sem editar arquivo de shell

Data: 21/09/2026. Contexto: quem instala o Cialai não ganha nada no terminal. O pedido é que digitar `cialai` abra o app em qualquer máquina, para quem instalou por dmg, msi, deb, rpm ou AppImage. O `install.sh` público mora no repositório do site e cobre só macOS e Linux, então ele não serve como caminho único.

Decisão: o próprio app instala o comando, na primeira abertura, e confere o conteúdo a cada abertura. O script é embutido em tempo de compilação e gravado com o mesmo cuidado do gancho do Claude Code: escrita atômica, gravação só quando o conteúdo muda, permissão de execução no unix e cópia de segurança antes de sobrescrever. Arquivo com esse nome que não carregue o marcador `cialai-command v1` nunca é sobrescrito nem apagado sem o usuário pedir. O comando apenas abre o app, sem argumentos nem subcomandos.

No POSIX o destino é `~/.local/bin` e o app **não edita arquivo de shell nenhum**. O raio de dano não justifica o contrário: um `.zshrc` corrompido quebra todo shell novo da máquina, enquanto a falha evitada é apenas o comando não ser encontrado. Não existe um arquivo certo a escolher entre `.zshrc`, `.zprofile`, `.bashrc`, `.bash_profile` e o do fish, e dotfiles de quem programa costumam ser symlink de um repositório. Quando a pasta está fora do PATH, as Preferências mostram a linha exata para colar. No Windows a conclusão se inverte, e a assimetria é proposital: lá o PATH do usuário não é arquivo pessoal, é o valor `Path` em `HKCU\Environment`, mecanismo por usuário e sem administrador que o rustup e o instalador do Node usam.

Alternativa rejeitada: chamar o executável direto no macOS. Sem `tauri-plugin-single-instance`, isso cria uma segunda instância disputando `preferences.json`, o jornal de terminais, a porta do túnel e o perfil do Dev Browser, e o processo nasce no grupo do shell, morrendo quando o terminal fecha. Também foi rejeitado um segundo `externalBin`, que mexeria em campos que `tools/check/desktop-scaffold.mjs` fixa.

Consequência: entra o módulo `apps/desktop/src-tauri/src/cli.rs` com os três comandos `cli_status`, `cli_install` e `cli_uninstall`, mais o gancho no `setup`, numa thread separada, que nunca derruba o app e registra o motivo por `diagnostics::note`. O caminho do app é gravado na instalação no Linux e no Windows, respeitando `$APPIMAGE` como o sidecar do túnel já faz, e o gancho não instala quando o app roda de um volume montado, que é o caso de abrir direto do dmg. Remover pela linha das Preferências apaga o script e deixa a lápide `cli-disabled` em `app_config_dir`, para a abertura seguinte não reinstalar. São doze testes no módulo, incluindo a sintaxe dos scripts POSIX conferida pelo próprio `sh`, e contratos novos em `tools/check/platform-preferences.mjs`.

A instância única no Linux fica resolvida por uma guarda com `pgrep`, que cobre o caso comum e não a corrida. A solução de raiz é `tauri-plugin-single-instance` e ficou como trabalho seguinte.

## 045 Foco do webview e CSP no Windows

Data: 25/09/2026. Contexto: o primeiro relato de Windows 11 dizia que o app abria e não aceitava nenhuma tecla, com os cliques funcionando. A máquina virtual reproduziu: `lib.rs` pedia foco ao webview em resposta ao próprio `Focused(true)`, que no Windows o Tauri sintetiza a partir do `GotFocus` do WebView2, e as duas janelas do WebView2 trocaram o foco 69 vezes em 45 s. No mesmo ambiente o terminal saía sem cores e com fonte proporcional, porque o Tauri acrescenta ao `style-src` o hash do `<style>` do `index.html` e, com um hash presente, o navegador ignora `'unsafe-inline'` e bloqueia a folha que o xterm injeta.

Decisão: no Windows o app nunca pede foco ao webview em resposta a evento de foco ou de redimensionamento; a chamada continua no macOS e no Linux, onde ela resolve o foco inicial. E o `style-src` da CSP fica como escrito, sem hash, nos três sistemas, por `dangerousDisableAssetCspModification: ["style-src"]`; `script-src` continua recebendo o hash.

Alternativa rejeitada: pedir o foco com um atraso ou só quando o webview não o tem. O `GotFocus` chega depois do pedido e reabre o laço; e não existe leitura confiável de quem tem o foco entre as duas janelas do WebView2. Para a CSP, mover a folha do xterm para um arquivo estático não resolve, porque o xterm gera a folha em tempo de execução a partir do tema.

Consequência: a regra de foco vale para qualquer código novo de janela no Windows, e o terminal passa a depender de `'unsafe-inline'` em `style-src`, o que já era a política declarada. Com isso entraram também os candidatos padrão de PATH do Windows, o PATH lido do registro a cada shell e o descarte de `ESC[I` e `ESC[O`, todos provados na mesma máquina virtual. Evidência em `docs/evidence/plano-2026-09-18/windows/README.md`.

## 046 Início do celular alimentado pela página do computador

Data: 03/10/2026. Contexto: a reformulação visual do celular, com as referências em `docs/design-references`, pede no Início o uso real do Codex e do Claude Code, os computadores e os projetos. Esses dados existem no computador e só chegam pela ponte da página, `agent_profiles`, `list_repo_dirs` e o estado de sessões do `runtime.js`; o Início é nativo, e o proxy exige o cookie da página e só fica aberto com o terminal aberto ou nos 90 s depois.

Decisão: a página manda à casca um retrato, a mensagem `dashboard`, ao hidratar, a cada minuto e depois de as sessões mudarem. A casca valida o formato por inteiro, guarda o último retrato por computador em `dashboard.json` e mostra a idade dele. O e-mail das contas não sai da página. No sentido contrário, o Início abre o terminal com um pedido no bootstrap, `intent`, para retomar uma sessão, abrir uma nova numa pasta ou mostrar as contas; a página atende cada id uma vez, mesmo se recarregar. Favoritos e a conta exibida em cada agente ficam só no celular, por computador. Os ícones nativos passam a ser os do lucide por `react-native-svg`, substituindo os glifos desenhados com `View` da decisão 037.

Alternativa rejeitada: o app ler o computador sozinho por uma rota nova do proxy. Daria dados sempre frescos, mas mexe na autenticação do túnel e no ciclo do proxy, e fica para quando o retrato não bastar.

Consequência: sem abrir o terminal, os números podem estar defasados, e a tela diz há quanto tempo foram lidos. Sistema, memória e CPU do computador, contagem de pastas e arquivos, nome e foto da pessoa e notificações não existem no computador e não aparecem. A barra inferior fica só nas telas nativas; a página do terminal continua sendo desmontada ao trocar de aba.

## 047 Projetos e sessão nova em três etapas

Data: 03/10/2026. Contexto: a etapa 4 da reformulação do celular pede uma tela Projetos com favoritos, recentes, filtro por computador e um jeito de adicionar atalho, e troca o seletor de pasta da página por um fluxo em três etapas: projeto, agente e configuração. O app nativo não lê pastas nem contas do computador; só a página alcança `list_dirs`, `list_repo_dirs` e `agent_profiles`.

Decisão: o fluxo de três etapas e o navegador de pastas ficam na página, em tela cheia, e substituem o `NewSessionPopover` só no celular. O pedido `new-session` com pasta passa a preencher o fluxo na etapa do agente, sem abrir a sessão: nada começa sem o toque em Abrir sessão. A etapa do agente mostra o terminal padrão, o Claude Code e o Codex com as contas reais e os limites da última leitura; nenhuma conta é bloqueada pelo número, que pode estar velho. A conta escolhida vale só para a sessão: o shell abre na pasta e, quando sobe, a página chama `pty_launch_agent` com o perfil, sem `agent_profile_select`. O retrato `dashboard` passa a levar `recent`, as últimas pastas do telefone, opcional para páginas antigas. Adicionar projeto abre o terminal com o pedido `pick-project`, a página mostra o navegador e devolve a mensagem `project-picked`, e a casca guarda a pasta como favorito daquele computador. Remover um atalho só muda `dashboard.json` no celular.

Alternativa rejeitada: o fluxo nativo, com a casca pedindo listagens à página por mensagens de ida e volta. Seria mais fiel ao desenho nativo, mas cria um canal de chamadas pela ponte e duplica a navegação de pastas.

Consequência: o card de projeto mostra só o que existe: nome, computador, caminho curto e sessões abertas na pasta. Contagem de pastas e arquivos continua fora, como na decisão 046. A ordem dos favoritos muda por Subir e Descer no menu do projeto.

## 048 Teclado especial e comandos rápidos no terminal do celular

Data: 03/10/2026. Contexto: a etapa 6 da reformulação do celular pede um teclado especial com Ctrl, Alt, Shift e Meta como modificadores, setas em cruz, Home, End, Page Up, Page Down, teclas de função e símbolos, e um painel separado de comandos rápidos. A página tinha só a fileira de nove teclas com sequências escritas à mão: as setas saíam sempre em CSI, mesmo com o programa no modo de cursor de aplicação, e não havia como combinar um modificador com uma letra.

Decisão: um controlador só, `packages/ui/src/terminals/special-keys.js`, recebe os toques, guarda os modificadores armados e codifica cada tecla em `key-encoder.js` com o DECCKM do terminal no momento do toque. A tabela é a do `evaluateKeyboardEvent` do xterm, e `check-special-keys.mjs` compara as duas em mais de 800 combinações. Onde o xterm.js deixa a tecla para o navegador, valem os terminais do Linux: Ctrl Shift letra sai como Ctrl letra, porque o xterm.js 6 não implementa o protocolo de teclado do kitty e nenhum programa recebe CSI u por ele; Insert e Page Up/Down levam o modificador no parâmetro; Meta prefixa ESC nos caracteres. Ctrl C sai como ETX e interrompe, nunca copia. A tecla sai no `click`, e só as setas, Backspace, Delete e Page Up/Down repetem quando seguradas, depois de 400 ms e a cada 80 ms, sempre esperando a escrita anterior voltar. O teclado nativo combina com os modificadores pelo `onData` do xterm: com Ctrl armado, um caractere só vira a combinação; colagem e palavra inteira passam intactas e o modificador continua armado. O painel fica no fluxo da coluna, abaixo do terminal, que encolhe em vez de ser coberto; abrir o painel fecha o teclado do aparelho, e tocar no terminal fecha o painel. A barra segue a referência: Teclas, até três favoritos, comandos rápidos e o botão rosa que abre a caixa de texto da decisão 039, que substitui o balão flutuante. Comandos rápidos nunca executam da lista: a prévia mostra o texto e oferece Inserir e Executar; destrutivos e os marcados pedem um segundo toque, e o formulário recusa texto que pareça senha ou token. Preferências e comandos ficam no `localStorage` da página, por computador; a vibração usa `navigator.vibrate` e só aparece onde existe.

Alternativa rejeitada: guardar comandos e preferências na casca nativa, com uma mensagem nova na ponte e no `__CIALAI_SHELL__`. Valeriam para todos os computadores, mas exigiriam build nativo e mudariam a ponte só para isso. A vibração do iOS, por `expo-haptics`, fica pelo mesmo motivo.

Consequência: nada muda no protocolo remoto nem na ponte; o teclado chega ao celular com a versão nova do desktop. `runtime.js` ganha `setInputTransform`, `applicationCursorKeys`, `blurTerminal` e `onTerminalFocus`, e `sendKey` passa a devolver a promessa da escrita. Os comandos e as preferências se perdem se a origem da página mudar, e cada computador tem a sua lista. No iPhone não há vibração. Um PTY local, com a tela lida pelo `pyte`, conferiu Ctrl C, Ctrl D, Ctrl L, Ctrl Shift P como `^P`, Alt B e Alt F, Tab, setas, Home, End, Page Up, Page Down, Esc e F2 em bash, less, vim, Claude Code 2.1.289 e Codex 0.160.0, sem enviar nenhum prompt aos agentes. A alternância entre os teclados, a repetição ao segurar, a vibração e o uso com o aparelho na mão continuam pendentes de conferência em iOS e Android.

## 049 Agentes, ajustes e avisos locais no celular

Data: 03/10/2026. Contexto: a etapa 7 da reformulação do celular pede uma aba Agentes com as contas e os limites do Codex e do Claude Code, o modal de contas reformulado, e uma tela Ajustes com aparência, idioma, biometria, notificações, diagnóstico e sobre, sem opção que não funcione. O app não tinha notificações, e o nível de log não era guardado.

Decisão: a aba Agentes é nativa e lê o mesmo retrato `dashboard` do Início. Cada conta vira um card com plano, selo Padrão na conta ativa, que é a que as sessões novas usam, e uma barra por janela; o Codex mostra a janela de cinco horas e a semanal separadas, e o Claude Code as janelas que a leitura trouxe. Trocar conta abre o terminal com o pedido `profiles` e a troca acontece no modal da página, por `agent_profile_select`, como antes; o celular não troca conta sozinho e a ponte não muda. O modal da página ganha cartões, barras, selos, cartões fantasmas durante a leitura e erro com Tentar de novo, com a mesma lógica. Os avisos são locais, por `expo-notifications`: ao chegar um retrato novo, a casca compara com o anterior e avisa quando uma sessão que rodava termina ou falha, e quando uma janela de uso passa de 75% ou chega a 100%. Os dois avisos começam desligados e a permissão é pedida ao ligar o primeiro. O nível de log passa a ser guardado no Secure Store, como o tema e a biometria.

Alternativa rejeitada: push remoto, que avisaria com o app fechado, mas exige servidor, token do aparelho e o entitlement de push no iOS, e por isso o plugin do `expo-notifications` fica fora da configuração. Também ficou fora o aviso de atualização do app, porque nada no app sabe que existe versão nova. O selo de padrão do computador, `isDefault`, não entrou no retrato; no celular, Padrão é a conta ativa.

Consequência: os avisos só saem enquanto a página do computador manda retratos, com o terminal aberto ou guardado nos 90 s, e enquanto o sistema não suspende o app; com o app fechado nada chega, e o texto dos ajustes diz isso. A primeira leitura de um computador nunca avisa, e uma sessão que só sumiu do retrato também não. Conta como primeira leitura a que chega mais de três minutos depois da anterior, como a que se compara com o retrato guardado em disco desde a última abertura: o que mudou nesse intervalo não é novidade. O `expo-notifications` exige um build novo do dev client. Testes cobrem a comparação dos retratos, as telas e as preferências; a permissão real e a entrega do aviso em iOS e Android continuam pendentes de conferência em aparelho.

## 050 Auditoria do celular e alinhamento com o site

Data: 08/10/2026. Contexto: a etapa 8 auditou a reformulação do celular contra as referências e, em seguida, o pedido foi alinhar o app ao site cialai.com.br: o mesmo logo, os mesmos raios, a mesma fonte e cabeçalhos que não somem na rolagem. A auditoria achou o tema escolhido nos ajustes ignorado no carregamento e no fundo das abas, a demonstração `?terminais=demo` alcançável em qualquer página, memória zerada mostrada como "1 KB", texto branco sobre o rosa claro, alvos de toque de 40 px, a repetição das setas presa ao modo de cursor do início do toque e o terminal do celular claro no tema claro, ao contrário das referências.

Decisão: as chaves de demonstração da URL, `terminais`, `tunnel` e `notch`, passam por `packages/ui/src/lib/demo.js` e são ignoradas dentro do Tauri e da página aberta pela casca nativa. No celular o terminal é sempre escuro, `#202127`, com o tema ANSI escuro; o computador segue a aparência. A repetição das teclas codifica a sequência de novo a cada envio. A paleta antiga `usePalette` sai, e as telas que restavam usam os tokens e os componentes `ChoiceRow`, `Notice` e `BrandMark`. Do site vêm: os raios de 12 px nos botões, segmentados, campos, interruptores e blocos de ícone e de 20 px nos cards, no app e na página; a fonte Outfit, embutida no app em cinco arquivos estáticos de 400 a 800 pelo plugin do `expo-font` e na página como a variável WOFF2, sob a OFL-1.1; o logo do cabeçalho, recortado de `brand/logo/cialai-lockup-1-4k.png`; e os botões suaves de Discord e WhatsApp. Os botões do cabeçalho são quadrados rosa de 40 px com ícone branco, em `#E23B84` nos dois temas para o branco ter contraste. O interruptor deixa de ser o `Switch` do sistema, que não aceita outro raio, e vira um trilho próprio com a linha inteira como alvo. O Início perde a saudação e ganha o cabeçalho fixo fora da rolagem, as ações rápidas usam rótulos curtos e a aba Agentes perde o seletor Contas e Detalhes de uso: os detalhes de cada conta ficam na folha da engrenagem.

Alternativa rejeitada: a fonte variável também no app nativo. O Android não escolhe peso numa fonte variável pelo `fontWeight`, e cinco arquivos estáticos dão o mesmo desenho nos dois sistemas.

Consequência: o app precisa de um build novo para levar as fontes. A demonstração continua valendo em navegador puro, onde rodam a fixture do telefone e as checagens de navegador. As telas nativas podem ser vistas no navegador por uma prévia com react-native-web mantida fora do repositório, que não substitui o aparelho: a fonte, o interruptor e a área segura só ficam iguais no build nativo.

## 051 Primeiro acesso no início, com as abas do computador travadas

Data: 09/10/2026. Contexto: sem computador vinculado, o app abria direto na tela de vínculo, quase vazia, sem a identidade nem a barra inferior. Uma falha ao ler `desktops.json` também levava a ela, o que convidava a vincular por cima de vínculos que só não tinham sido lidos.

Decisão: o app abre sempre no início, inclusive sem computador. Enquanto a loja é lida, o início mostra um esqueleto e a barra; lida e vazia, mostra o convite com ilustração, "Conecte seu primeiro computador", o botão Vincular computador e os três passos do vínculo; com falha de leitura, mostra o erro com Tentar de novo e não oferece vínculo. O aviso de perfis antigos do Headscale aparece no convite e segue para a tela de vínculo. A checagem de acesso fica num lugar só, `guardAction` em `state/machine.ts`, aplicada pelo `dispatch` do `App.tsx`: sem vínculo, as ações que levam a Computadores, Projetos, Agentes, terminal e tela sem conexão viram o início, venham da barra, de um atalho ou do núcleo. A barra mostra Terminais, Projetos e Agentes em cinza e sem toque, por `lockedTabs`; Início e Ajustes ficam livres. Esquecer o último computador devolve o início ao convite. Computador desconectado continua vinculado e não trava nada. O fluxo de vínculo, o armazenamento e os protocolos não mudaram: a tela de vínculo ganha voltar ao início sempre, inclusive pelo voltar do Android, e o vínculo bem-sucedido continua abrindo o terminal do computador novo, de onde o voltar leva ao painel já liberado.

Consequência: a tela de vínculo deixa de ser a abertura do app e passa a ser só o fluxo aberto pelo convite, pelo atalho Vincular e pela lista de computadores. Testes de `App.test.js` cobrem primeira instalação, vínculo, reabertura com computador fora de alcance, remoção do último computador e falha de leitura; a conferência em aparelho fica pendente de novo build.


## 052 Agentes em lista plana, um card por agente no início, um cabeçalho na sessão e Projetos em lista

Data: 11/10/2026. Contexto: a revisão da 0.2.11 no aparelho pediu cinco ajustes de interface no celular. O glifo do Claude Code levava a cor da marca, laranja, e o do Codex a tinta de texto, destoando no tema escuro. O Início desenhava um card por perfil de cada agente e rolava de lado com mais de dois, o que escondia o segundo agente. A aba Agentes agrupava as contas por agente, com cabeçalho, contagem, selo Padrão, botão Trocar conta e engrenagem em cada card. A tela da sessão tinha dois cabeçalhos, o nativo com o computador e o da página com o voltar. Projetos só existia em cards.

Decisão: o glifo do agente usa a tinta de texto para os dois, no app e na página, e `agentColors` sai dos tokens, para a mesma regra valer em qualquer agente e tema. O Início mostra um card por agente, lado a lado, com a conta em uso no computador e só a janela principal dela; sem conta em uso vale a escolhida na folha, depois a primeira. A aba Agentes vira uma lista plana, como a Barra de IA do desktop: as contas em uso primeiro, o resto na ordem do computador, cada linha com glifo, rótulo da conta, agente, plano, selo Em uso, janela principal e semanal, e a linha inteira abre a folha de detalhes; o selo Padrão, o botão Trocar conta, a engrenagem e a contagem por agente saem, e um agente sem conta mantém o card com Adicionar conta. Na sessão fica um cabeçalho só, o da página, confirmado pelo usuário: a página passa a avisar o painel atual pela mensagem `view`, com `list`, `terminal` ou `files`, a casca aceita só esse formato exato e esconde a barra nativa fora da lista, voltando a mostrá-la quando a página recarrega; a faixa Reconectando continua em qualquer painel. Projetos ganha os modos grade e lista, grade por padrão, com a troca no cabeçalho pelo ícone da vista destino e a escolha guardada no Secure Store. Ajustes fica mais compacto, com títulos menores, menos ar entre seções e alvos de toque de 48 px, sem mexer nos 44 px mínimos.

Alternativa rejeitada: manter os dois cabeçalhos e só encolher o nativo. O usuário escolheu o da sessão, que já tem o voltar e o nome da sessão; o nome do computador continua na lista, onde a troca de computador faz sentido. Também ficou fora reordenar a lista de Agentes a cada troca de conta em uso: a ordem muda só quando o retrato muda.

Consequência: `mobile.agents.default`, `switch`, `switchFor` e `count` saem dos três dicionários e `mobile.agents.inUse`, `mobile.projects.viewList` e `mobile.projects.viewGrid` entram. A ponte ganha a mensagem `view`, só da página para a casca; páginas antigas não a mandam e a barra fica sempre visível, como antes. Testes cobrem a ordem da lista, a conta do card do Início, a mensagem `view`, a barra escondida e a lista de Projetos; a conferência no aparelho fica pendente de novo build.

## 053 Escopo inicial do Cialai Pro

Data: 13/10/2026. Contexto: a Ordinum quer uma modalidade premium do Cialai que dê mais funções ao estúdio de terminais e ao app, sem mudar a proposta original de ambiente de desenvolvimento remoto, open source e com conectividade que não depende de servidor da pessoa, da Ordinum ou do projeto. Era preciso fixar o que entra nessa modalidade antes de qualquer desenvolvimento.

Decisão: o escopo inicial planejado do Cialai Pro é composto exclusivamente por Multi-Device Sessions e Agents Manager, descritos no documento 17. Multi-Device Sessions leva uma mesma sessão a vários computadores e celulares, com troca de aparelho sem perder o contexto. Agents Manager é um painel dentro do espaço do terminal, que a pessoa expande ou recolhe, com os agentes, subagentes e processos paralelos da sessão. As duas funções ficam como planejadas. O layout visual do Agents Manager não é definido agora.

Alternativa rejeitada: um Pro feito de serviços hospedados pela Ordinum, como push remoto e relé próprio. Ele exigiria servidor e conta, contrariando a conectividade sem servidor do produto. Também ficou fora antecipar outras funções Pro sem definição.

Consequência: tudo que a edição aberta faz hoje continua nela, e o Pro usa a mesma conectividade direta e pelo Tor. Preço, licenciamento e regras comerciais ficam fora da documentação do produto neste momento. Uma função nova no Pro exige decisão nova neste registro e atualiza a tabela de escopo do documento 17. As tarefas de desenvolvimento entram no documento 11 só quando o desenvolvimento for aprovado.

## 054 Perfis de agentes com tutorial e menu de contas no shell

Data: 21/10/2026, incorporada em 25/10/2026. Contexto: criar uma conta nova pedia um nome numa caixa solta e abria o agente no terminal selecionado, com a pasta vazia. Quem tem várias contas do mesmo agente ainda precisava escolher a conta antes de abrir a sessão, ou exportar a variável na mão. O desenho foi aprovado num rascunho no navegador em 21/10/2026 e implementado naquele dia numa cópia antiga do repositório, parada na 0.2.2; aqui ele foi encaixado na conta ativa da decisão 042.

Decisão: o modal Perfis de agentes reúne as contas com a cota, o formulário Criar e entrar e, ao lado, um tutorial animado do menu de contas, em 60% e 40% da largura. Um perfil novo recebe do padrão as instruções por link e a configuração por cópia, e o login roda numa sessão nova na pasta pessoal, digitado pelo computador. Nas sessões do Cialai, digitar `codex` ou `claude` com mais de uma conta pergunta qual usar: Enter repete a última conta da pasta, um número troca, a esgotada fica para trás e `codex +nome` vai direto. O nome de perfil passa a aceitar sublinhado, porque pastas já existentes com sublinhado no nome não podiam ser escolhidas.

Alternativa rejeitada: um menu para o sistema inteiro, por função no `.zshrc` da pessoa. Ele mexeria em arquivo do usuário fora do Cialai e valeria em terminal onde o Cialai não publica a cota. Também ficou fora o menu interativo de setas, que pediria um programa próprio no PATH.

Consequência: a decisão 042 deixa de criar a pasta vazia, e continua valendo que nenhuma credencial é copiada. Uma conta nomeada escolhida para os terminais novos vem no ambiente e dispensa o menu. Entram `agent_menu_publish`, fora da ponte, e o campo `login` de `pty_launch_agent`. Testes cobrem a injeção nos três shells, a publicação, os scripts reais de zsh e bash com um agente falso, a cópia do perfil padrão e a linha de login. O PowerShell 5.1, o Windows real, o Linux real e a janela do Tauri ainda não foram conferidos.

## 055 Estado do Codex pelo terminal da sessão, e nunca pelo daemon compartilhado

Data: 25/10/2026. Contexto: com várias sessões Codex na mesma pasta, os cards passavam a mostrar o mesmo estado, como Resposta entregue. Desde a 0.163 o Codex atende todas as abas do mesmo perfil por um daemon `codex app-server`, que nasce filho do Codex da primeira aba e segura os rollouts de todas. O estúdio tratava o rollout aberto por um processo da árvore como prova de que a conversa era daquela sessão, então a primeira aba herdava a conversa de outra, as outras ficavam sem estado, e o id errado entrava no registro de retomada e se espalhava depois de reiniciar. Reproduzido com três abas reais e um turno só na terceira.

Decisão: o turno do Codex vem da sequência `OSC 7501` que ele escreve no próprio terminal a cada mudança, `state=working`, `done`, `idle` ou `blocked` com `kind`, lida da saída do PTY de cada sessão. Ela só vale enquanto o agente mostrado no card é o Codex e é esquecida quando ele sai, para o estado de uma execução anterior não valer na próxima. O daemon compartilhado nunca prova de quem é uma conversa e fica fora da árvore da sessão, com o que ele gasta e executa. Na Barra de IA, cada rollout vivo do perfil vira uma sessão, em vez de só o mais recente.

Alternativa rejeitada: escolher o rollout pela pasta ou pela data, que daria a mesma conversa a todas as abas da pasta. Também ficou fora perguntar ao daemon qual aba está em qual conversa, que dependeria de um protocolo interno do Codex.

Consequência: o Codex passa a aparecer como aguardando você no estúdio, quando pede permissão. Uma sessão atendida pelo daemon fica sem id de conversa, e por isso sem retomada automática, até o Codex expor esse vínculo; antes ela recebia o id de outra aba. A UI descarta métricas que voltam depois de uma reconexão e só adota um PTY sem tag pela pasta quando ela aponta uma sessão e mais nenhuma. Testes cobrem a leitura da sequência cortada entre lotes, três abas na mesma pasta com o daemon na árvore da primeira, a saída e a volta do Codex, outro agente na mesma pasta, os cards no mesmo runtime e a Barra de IA com duas conversas.

## 056 Menu de contas com setas e agente fora de subshell

Data: 25/10/2026. Contexto: na 0.4.0 o menu de contas pedia o número da conta, e depois da escolha o zsh e o bash rodavam o agente num subshell `( ... )`. O subshell vira o grupo em primeiro plano do terminal, então o card lia `zsh` no lugar do Claude Code ou do Codex e perdia o perfil e o uso do plano. Os testes da 0.4.0 rodavam o menu sem terminal e nunca chegavam a esse caminho.

Decisão: a conta se escolhe com as setas, ou com `j` e `k`, e Enter abre; o número continua abrindo a conta dele direto, e Esc, `q` ou Ctrl+C desistem. Tudo em shell puro, no zsh, no bash 3.2 do macOS e no PowerShell 5.1 e 7, sem programa novo no PATH. O agente roda no próprio shell, com a pasta da conta numa variável local exportada no zsh e no bash; no bash a conta padrão tira as variáveis do ambiente e devolve depois, porque lá `local` seguido de `unset` ainda entrega o valor de fora ao filho. No Windows o menu desenha pelas APIs do console e troca a saída para UTF-8 só enquanto está aberto. Por segurança, o card também acha o agente dentro do grupo em primeiro plano quando o líder do grupo é um shell ou um lançador, e a leitura da linha de comando de um processo é refeita quando o executável dele muda num `exec`.

Alternativa rejeitada: um programa de menu próprio no PATH, que resolveria as setas com uma biblioteca de terminal mas pediria um binário por sistema e mais um arquivo para manter atualizado.

Consequência: a decisão 054 deixa de ter o menu por número e a recusa às setas. O script do PowerShell vai sem comentários e sem recuo no `-EncodedCommand`, para caber no limite da linha de comando do Windows. Testes novos dirigem o menu num terminal de verdade no zsh, no bash e no PowerShell, com setas, número, Enter e Esc, e conferem que o agente é filho do shell e lidera o próprio grupo; outro abre uma sessão como o app, escolhe a conta com a seta e confere nas métricas o agente e o perfil em primeiro plano.

## 057 Caminho de arquivo clicável na saída do terminal

Data: 26/10/2026. Contexto: o terminal só tornava clicável link `http`, que abria no navegador. Um caminho de arquivo na saída, como o `temp/.../relatorio.json` que uma ferramenta imprime, não fazia nada no clique, ao contrário do terminal do VS Code, onde o caminho abre o arquivo. A base já existia: o app sabe o diretório vivo de cada sessão e já abre arquivo no editor pela ação `openPath`.

Decisão: a saída ganha um provedor de link de caminho no xterm. A varredura do texto é pura: reconhece caminho absoluto, relativo, com `~` e do Windows, mais os sufixos de local `:linha`, `:linha:coluna`, `(linha,coluna)` e o `File "...", line N` do Python. O caminho se resolve contra o diretório do processo em primeiro plano, senão o do shell, senão a pasta da sessão, e só vira link quando existe no disco e é um arquivo, conferido ao passar o mouse com um cache curto. O clique simples abre, igual ao link `http` que o app já reconhece, e abre o arquivo no editor da sessão de onde o clique veio. O provedor fala com o editor por um evento `open-file` no barramento do runtime, sem importar o editor de volta e criar ciclo.

Alternativa rejeitada: exigir Cmd ou Ctrl no clique, como o VS Code. O app já abre link `http` no clique simples, então pedir modificador só para caminho seria incoerente e menos descoberto.

Consequência: a conta de célula e de linha quebrada é a mesma do `WebLinkProvider` do xterm, que trabalha só com a API pública do terminal. Um teste unitário cobre a varredura e a resolução, inclusive o caminho do Windows; um teste de integração dirige o provedor com um buffer de células fiel, cobrindo range, quebra de linha, filtro pela existência e a linha e a coluna no clique. A paridade com o xterm de verdade e o clique que abre a aba foram conferidos no app em dev.

Correção na 0.4.3, 27/10/2026: a 0.4.2 saiu com dois buracos porque foi provada só no app em dev, onde o `fs.stat` do demo sempre diz que o arquivo existe, e com caminhos em ASCII. No app real, letra acentuada cortava o token, `Logística.pptx` virava `stica.pptx`, e nome com espaço não era tratado. O reconhecedor passou a usar `\p{L}` e `\p{N}` com a flag `u`, então qualquer letra conta como parte do nome; para o espaço, o âncora com a extensão é esticado para a esquerda por cima dos espaços e só o trecho que é um arquivo de verdade no disco vira link, decidido pelo próprio disco. O teste que faltava foi escrito: cria arquivos reais com acento e espaço no nome e confere a resolução, no lugar do mock permissivo.

## 058 Cialai Broto como terceira persona

Data: 28/10/2026.

Contexto: A execução em outra máquina precisa de uma ponta separada do estúdio.

Decisão: Programa gratuito e aberto, com um hospedeiro por Broto e vários Brotos por hospedeiro. Não equivale ao Multi-Device Sessions do Pro.

Alternativa rejeitada: Transformar o Broto em outro estúdio completo.

Consequência: A implementação segue o checklist único em docs/broto/08-roteiro.md.

## 059 Identidade e pareamento próprios do Broto

Data: 28/10/2026.

Contexto: Uma identidade de celular teria acesso aos terminais do hospedeiro.

Decisão: Papel broto, id bro_, token cbt1 e payload CIALAIB2. O registro v3 guarda kind e lê registros v2 sem kind como phone.

Alternativa rejeitada: Usar o mesmo papel e código do celular.

Consequência: A chave tem um único papel no registro; o payload próprio e a aprovação obrigatória estão preparados em BRO-003.

## 060 O hospedeiro não recebe ordens de um Broto

Data: 28/10/2026.

Contexto: A ponte atual permite controlar terminais locais.

Decisão: O papel persistido limita o Broto à rota /broto de RPC reversa. Celulares não acessam essa rota.

Alternativa rejeitada: Confiar no papel declarado pelo cliente ou numa guarda da interface.

Consequência: A borda recusa acesso cruzado antes de encaminhar à ponte. A RPC negocia hello versão 1 e só aceita comandos sujeitos às permissões do hospedeiro e ao teto local.

## 061 Windows do Broto sem Authenticode

Data: 28/10/2026.

Contexto: O desenho aprovado prevê distribuição Windows sem certificado de código.

Decisão: Distribuir sem Authenticode com somas assinadas, atestado de proveniência, SBOM e actions fixadas por SHA.

Alternativa rejeitada: Distribuir somente com soma sem assinatura.

Consequência: O pipeline e sua comprovação continuam pendentes; nenhuma release é autorizada pela execução local.

## 062 Todo celular pareado comanda os Brotos

Data: 28/10/2026.

Contexto: O celular espelha o estúdio do hospedeiro.

Decisão: Celulares vinculados podem comandar os Brotos pelas permissões do hospedeiro, sem conexão direta entre celular e Broto.

Alternativa rejeitada: Criar pareamento separado de cada celular com cada Broto.

Consequência: O roteamento de sessões remotas depende de BRO-008.

## 063 Lista Brotos ligando e janela de acompanhamento

Data: 28/10/2026.

Contexto: O código precisa ser levado até outra máquina e a aprovação pode demorar.

Decisão: Código aleatório de uso único válido por dez minutos, preso ao primeiro aparelho. Aprovação obrigatória na lista Brotos ligando. Pausar recusa novas ordens sem desfazer vínculo; Desconectar esquece o hospedeiro e exige código novo.

Alternativa rejeitada: Aprovação automática pelo código e espera HTTP longa como no celular.

Consequência: Pedido guardado até decisão ou expiração, com janela de monitoramento e controle local. Desenvolvimento local autorizado em 28/10/2026 pelo pedido de execução do plano.

## 064 Confirmação do Broto segura a IA, não a pessoa

Data: 28/10/2026.

Contexto: No primeiro teste entre o Mac e a VM, o Abrir terminal da própria pessoa caiu na lista de comandos aguardando confirmação, e cada tecla digitada também cairia.

Decisão: No nível pedir confirmação, só o que a IA pede espera o sim da pessoa no hospedeiro. A pessoa no hospedeiro ou no celular opera direto, e redimensionar terminal nunca pede confirmação. Abrir terminal leva à tela de Terminais com a sessão do Broto selecionada, marcada pelo símbolo do Broto no card.

Alternativa rejeitada: Confirmar cada ação de qualquer autor, inclusive cada tecla da pessoa.

Consequência: O nível só leitura continua recusando a pessoa e a IA. A atividade do Broto deixa de registrar as consultas de leitura do hospedeiro e junta a digitação seguida numa linha.

## 065 CLI e skill para comandar Brotos

Data: 28/10/2026.

Contexto: A IA precisa comandar aparelhos sem configuração obrigatória de servidor MCP.

Decisão: O caminho principal é cialai broto, ensinado por uma skill cialai instalada a pedido. O MCP continua disponível.

Alternativa rejeitada: Registrar MCP obrigatoriamente ou injetar instruções fixas em toda conversa.

Consequência: O comando usa o IPC privado, sempre com autor IA, e exige o Cialai aberto.

## 066 Execução em fluxo e card IA

Data: 28/10/2026.

Contexto: A pessoa precisa acompanhar comandos da IA sem disputar o terminal interativo.

Decisão: Cada Broto tem uma sessão virtual de leitura com comandos e saída em fluxo; Ctrl C cancela a execução.

Alternativa rejeitada: Injetar comandos e marcadores no terminal da pessoa.

Consequência: Execução ganha eventos e cancelamento, mantendo resumo limitado na resposta final e histórico apenas em memória.

## 067 Arquivos pelo túnel

Data: 28/10/2026.

Contexto: a transferência de arquivos precisa de progresso, integridade e operações próprias pelo túnel.

Decisão: verbos próprios transferem blocos com SHA256 nos caminhos acessíveis à conta do Broto, sob as permissões de operação escolhidas pela pessoa. O contrato de acesso está na decisão 074.

Alternativa rejeitada: Colar base64 no terminal remoto.

Consequência: Recebimento parcial usa arquivo temporário; hash é conferido antes da entrega e sobrescrita exige intenção explícita.

## 068 Aprovação global com prazo

Data: 28/10/2026.

Contexto: Pedir confirmação somente em Dispositivos interrompe o acompanhamento em Terminais.

Decisão: Pedidos aparecem no topo do app e no card IA. A pessoa pode liberar aquele Broto por 15 minutos e encerrar antes.

Alternativa rejeitada: Liberar sem prazo ou exigir navegação para Dispositivos.

Consequência: A liberação fica somente em memória e respeita pausa, revogação e nível só acompanhar.


## 069 Proposta de lançador gráfico do Broto no Windows

Data: 28/10/2026.

Contexto: No ensaio pela ponte MCP, exec executou na Session 0 enquanto a conta comum estava no console em outra sessão. O monitor Tauri já roda na sessão interativa, mas não recebe ordens de lançamento gráfico. O contrato atual e a limitação estão em [MCP](../broto/06-mcp.md#aplicativos-gráficos-no-windows).

Proposta, ainda sem decisão: escolher uma das opções abaixo antes de implementar. Todas exigem um verbo explícito, a autorização normal do hospedeiro, o teto local, autoria e registro de atividade nas duas pontas. A escolha da sessão precisa ser explícita; ausência de usuário conectado ou de monitor deve retornar erro. Um Broto continua sem direito de comandar o hospedeiro.

| Opção | Segurança e operação | Custo estimado |
| --- | --- | --- |
| Monitor Tauri como lançador na própria sessão | Recomendação para avaliação. Evita transportar token de usuário. Exige IPC privado autenticado entre serviço e monitor, vínculo à mesma conta e sessão, IDs contra repetição, validade curta e confirmação da execução. Monitor fechado ou mais de uma sessão exige tratamento explícito. Não deve aceitar origem da WebView como autorização | Médio, com protocolo, testes de reconexão, múltiplas sessões e auditoria |
| Agente dedicado por usuário na sessão interativa | Isola o lançamento da janela do monitor e permite rodar sem a janela. Acrescenta um processo persistente, instalação por login, atualização e superfície de IPC com as mesmas proteções | Alto, com empacotamento e ciclo de vida próprios |
| Serviço transfere ou obtém token para criar processo na sessão gráfica | Exige gestão de tokens, desktop e ACLs. Amplia a área sensível e pode exigir privilégios que o executor remove por segurança. As tentativas de laboratório não aprovaram esse caminho | Alto e com revisão de segurança adicional |
| Manter execução de terminal e orientar abertura local pela pessoa | Mantém o contrato atual. Não atende automação de janela, mas não introduz novo executor ou protocolo | Baixo |

Alternativa rejeitada para adoção automática: usar registro, início e remoção de tarefa agendada como se fosse o lançador oficial. O ensaio demonstra utilidade como contorno, mas não resolve limpeza após queda, foco de janela ou ciclo de vida de uma API suportada.

Consequência: nenhuma opção foi implementada ou autorizada por esta proposta. A descrição das ferramentas informa a limitação de Session 0 enquanto o usuário escolhe.

## 070 Proposta de espera com fronteira de comando

Data: 28/10/2026.

Contexto: A leitura bruta do PTY inclui o eco da entrada, e um marcador na própria linha pode satisfazer esperar_texto antes da saída desejada. O offset separa histórico, mas não separa o eco futuro da resposta.

Proposta, ainda sem decisão: avaliar integração de shell optativa que publique início e fim de comando com um ID e offsets reconhecidos pelo Broto. Uma operação futura poderia esperar somente dentro dessa fronteira, com erro explícito quando o shell não oferecer a capacidade. O protocolo precisaria cobrir shell comum, PowerShell, cmd e programas que assumem o terminal, além de entrada simultânea pela pessoa. A saída remota continuaria sendo dado não confiável; um marcador forjado por um programa não pode conceder permissão ou executar ações.

Alternativas: um verbo de escrita que devolve offset torna a coleta posterior mais simples, mas sozinho não exclui eco que chega depois; um executor separado por comando já existe em exec e deve ser preferido quando não houver interação. Filtrar linhas iguais à entrada é rejeitado como solução geral, pois pode apagar saída legítima e falha com edição, sequências ANSI e eco parcial.

Consequência: a semântica atual de esperar_texto permanece busca no fluxo bruto, documentada no [MCP](../broto/06-mcp.md#prazos-e-eco-do-terminal). Não foram implementados filtro heurístico, marcador montado em pedaços ou alteração silenciosa do shell da pessoa.

## 071 Distribuição inicial do Broto para Windows e Linux

Data: 29/10/2026.

Contexto: o usuário autorizou preparar, commitar e publicar o Cialai 0.5.0 e os instaladores iniciais do Broto, com uma seção simples na home e uma página própria no site. Pediu deixar o Broto para macOS fora desta etapa.

Decisão: distribuir o Broto 0.1.0 como prévia independente para Windows x64 e Linux x64, sem submissão a lojas. Publicar NSIS, DEB e RPM diretamente, com integridade assinada por uma chave própria, arquivos de atualização e SBOM. O Cialai 0.5.0 mantém seus três sistemas desktop e seu canal de atualização. Os aplicativos móveis não são enviados novamente nesta entrega.

Alternativa rejeitada: exigir o instalador macOS do Broto antes da prévia ou misturar sua tag e seu manifesto com os do hospedeiro.

Consequência: a tag broto-v0.1.0 não substitui latest do Cialai. A página do Broto mostra somente os instaladores desta etapa. Provas físicas, aceite BRO-022 e distribuição macOS continuam separados do estado desta prévia.

## 072 Broto com os poderes da conta, administrador incluído

Data: 29/10/2026.

Contexto: instalar programas, configurar serviços e administrar a máquina do Broto são tarefas do produto e usam os poderes da conta escolhida na instalação.

Decisão: o Broto roda com os poderes da conta onde foi instalado. O instalador do Windows aceita a conta de administrador e o serviço dela recebe o token completo, porque o logon de serviço usa esse token. O executor aceita conta comum, token elevado, LocalSystem e root. Numa conta comum, o Windows tira SeImpersonatePrivilege e SeCreateGlobalPrivilege do serviço, para o shell usar os poderes da conta escolhida; numa conta de administrador, o token fica inteiro. A skill manda a IA rodar comandos de administrador direto quando o Broto for administrador.

Instalação: a pessoa escolhe a conta de execução; os poderes dessa conta se aplicam aos comandos, terminais e arquivos do Broto.

Consequência: um hospedeiro comprometido com um Broto administrador em livre tem a máquina inteira do Broto. Pedir confirmação, Pausar, Desconectar e o teto local seguem valendo. A transferência de arquivos segue os poderes da conta, conforme a decisão 074.

## 073 Skill do Cialai automática e editável

Data: 29/10/2026.

Contexto: a skill `cialai` dependia de um botão em Dispositivos e em Preferências, e a pessoa via o pedido de instalar. O usuário quer a skill sempre instalada e atualizada no Claude Code e no Codex, sem nada na tela, e uma seção em Configurações para ler, ver a última atualização e editar.

Decisão: o app instala e atualiza a skill sozinho, na abertura e a cada cinco minutos, para cada IA encontrada. A versão vem só da release, embutida no app. Em Preferências, a seção Skill do Cialai mostra o texto, a última atualização, a versão e o estado por IA. Editar ali ou direto no arquivo desliga a atualização automática e vale para as duas IAs, até Voltar à versão do Cialai. Arquivo próprio que o Cialai nunca gravou fica intocado.

Alternativa rejeitada: baixar a skill de um endereço do site, como `cialai.com.br/CLAUDE.md`. O usuário preferiu que ela só chegue pela release, que já é assinada e verificada pelo atualizador.

Consequência: some o botão de instalar e remover. Apagar o arquivo faz o Cialai gravá-lo de novo na conferência seguinte.

## 074 Arquivos do Broto com os poderes da conta

Data: 29/10/2026.

Contexto: enviar, receber e listar arquivos são funcionalidades do Broto e atendem às tarefas da pessoa e dos agentes na máquina remota.

Decisão: enviar, receber e listar arquivos faz parte do produto em qualquer caminho acessível à conta de execução do Broto, incluindo outras unidades, volumes montados e pastas do sistema. As permissões do sistema operacional definem o acesso efetivo. O uso padrão aceita diretamente o caminho solicitado, com as mesmas capacidades da conta usadas por comandos e terminais.

Operação: a pessoa informa o caminho de origem e o destino. A transferência usa o túnel do Broto, com progresso, verificação de integridade e resultado explícito.

Entrega: executor Go e binário do Broto distribuídos na versão 0.1.2 para Windows e Linux. `allowFiles`, os níveis de operação, Pausar, Desconectar, integridade por SHA256, limites de tamanho e sobrescrita explícita seguem seus contratos próprios. Informar o resultado real da operação e os erros do sistema quando ocorrerem.

Estado desta etapa: documentação, skill e executor alinhados ao requisito, com testes locais e nativos aprovados e distribuição verificada em [BRO-023](../broto/09-ia-no-comando.md#bro-023-arquivos-com-os-poderes-da-conta). As evidências registram somente as execuções efetivamente realizadas.

## 075 Broto Windows como LocalSystem, sem senha

Data: 31/10/2026.

Contexto: o serviço do Broto 0.1.2 rodava na conta de quem instalou e pedia a senha dela. Numa conta Microsoft essa senha é a do e-mail, não o PIN que a pessoa usa para entrar no Windows, e muita gente não lembra dela. O pedido de senha travava a instalação.

Decisão: o serviço e a tarefa de atualização rodam como LocalSystem. A instalação pede só a confirmação de administrador do Windows. O instalador passa ao serviço o SID da conta dona em `CIALAI_BROTO_OWNER_SID`, junto do perfil e do nome dela. O canal da janela, o estado e a pasta de versões aceitam a conta dona e LocalSystem. Comandos, terminais e arquivos rodam como LocalSystem, com a pasta pessoal da conta dona como perfil.

Consequência: o Broto tem os poderes de LocalSystem em qualquer conta, inclusive quando quem instalou é uma conta comum que pediu a autorização de um administrador. O Gerenciador de Credenciais, o registro HKCU e as unidades de rede mapeadas da conta dona não ficam acessíveis aos comandos. Abrir um programa na tela da pessoa continua pela tarefa agendada interativa. Um serviço já instalado com a senha da conta segue funcionando depois da atualização automática. Desde o Broto 0.1.4, a janela mostra Atualizar serviço para esse caso, e o instalador regrava os próprios arquivos da versão anterior, aponta o serviço para a versão nova e o passa para LocalSystem, pedindo só a confirmação do Windows. No Broto 0.1.3 essa reinstalação ainda falhava pela trava de configuração diferente. Rodar os comandos como a pessoa logada fica para uma etapa própria. A instalação continua na pasta da conta dona, e o serviço roda como LocalSystem o executável que está ali. Qualquer programa que rode nessa conta alcança LocalSystem trocando esses arquivos, além do caminho pelo canal da janela. Levar a instalação para uma pasta que só o sistema altera fica para decisão do usuário.

Prova em 31/10/2026 na VM Windows 11 25H2, com pacote assinado por chave temporária e versão `0.1.3-local`: a conta administradora `ordinum` instalou só com o Sim do UAC, sem senha; o serviço e o processo `serve` rodaram como LocalSystem; a tarefa de atualização ficou em SISTEMA; a conta conversou com o serviço pelo canal sem elevação; um estado antigo fechado só para a conta foi reaberto ao SYSTEM e o serviço subiu; o atualizador como SYSTEM passou da pasta de versões e parou na assinatura, como esperado com a chave temporária. Um hospedeiro de teste, o sidecar do Cialai compilado do mesmo código e operado por stdio, pareou com o Broto pela rede direta: `whoami` respondeu `autoridade nt\sistema`, o perfil apontou para a pasta da conta dona, um arquivo foi gravado e apagado em `C:\Windows\System32`, a listagem leu `C:\Windows\System32\config`, e o terminal abriu e rodou `whoami` como SYSTEM. O vínculo de teste foi desfeito no fim.

Distribuição em 31/10/2026: a tag `broto-v0.1.3` passou no `release-broto.yml` com Windows e Linux, o pacote Windows publicado traz o instalador sem pedido de senha, e o espelho `downloads/broto` recebeu os arquivos com assinatura e somas conferidas; o instalador e o pacote Windows baixados do site bateram com o `SHA256SUMS.txt` assinado. Não foram provados a instalação por conta comum com credencial de administrador, envio e recebimento de arquivos e uma atualização assinada de verdade. A migração do 0.1.4 tem testes automáticos do instalador; o ensaio na VM chegou a montar um serviço 0.1.2 com senha numa conta comum, mas a tela da VM congelou no pedido de credencial e a migração ali não foi concluída.

## 076 Grafo com seis vistas, ligações entre arquivos e cores por escolha

Data: 06/11/2026.

Contexto: a decisão 043 trouxe o grafo da documentação com uma vista só, a hierarquia física dos Markdown desenhada por forças, e quatro tons de cor. As ligações entre documentos ficaram no roadmap, porque pediam abrir arquivo. Com o uso, o pedido foi um grafo mais completo: outras formas de ver o esqueleto do projeto, trocadas na hora por um seletor discreto, o grafo local de um arquivo, uma vista em 3D, mais opções de cor e a leitura de outros tipos de arquivo além do Markdown.

Decisão: a 043 é revista em quatro pontos, e o resto dela continua valendo.

Vistas. Um seletor na barra do grafo troca entre Mapa, Árvore, Radial, Blocos, Vizinhos e 3D. O Mapa é a vista de forças de antes. Árvore e Radial desenham a hierarquia em camadas e em anéis, e Blocos dá a cada arquivo uma área proporcional aos bytes, para mostrar onde o projeto pesa. As três saem do `d3-hierarchy` e seguem a expansão do Mapa. Vizinhos é o grafo local: o arquivo em foco e os que ele cita ou que o citam, de um a três passos, até 300 arquivos. O 3D é a cena do Mapa numa simulação de três eixos do `d3-force-3d`, projetada no próprio canvas 2D e girada com o arraste.

Escopo. As opções do grafo escolhem entre Documentação, só os Markdown, como antes e por padrão, e Projeto inteiro, com todo arquivo que passa pelas mesmas exclusões, até 20 mil arquivos cortados pela ordem dos nomes.

Ligações. Depois da varredura, o Rust passa a abrir arquivos: lê até 512 KiB do começo de cada arquivo de texto conhecido e extrai as referências. Entram links, imagens, definições de referência e wikilinks do Markdown, com `<img src>` e `<a href>` dentro dele; `import`, `require` e `export from` de JS, TS e MDX; `@import`, `@use`, `@forward` e `url()` de CSS, Sass e Less; `src` e `href` de HTML; imports de Python; `mod` e `use` de Rust; e imports de Go resolvidos pelo `go.mod`. Uma referência só vira ligação quando o alvo está na lista de arquivos. A leitura tem prazo de 3 s, teto de 20 mil arquivos lidos, de 100 mil ligações e de 256 MiB de referências. O que cada arquivo referencia fica num cache por raiz, validado por tamanho e data, com 64 MiB para todas as raízes, e a próxima varredura relê só o que mudou. Arquivo simbólico não é lido e liga ao próprio alvo. Arquivo que só existe na nuvem, do OneDrive ou do iCloud, entra na lista sem ser lido, porque a leitura o baixaria. Uma leitura de ligações interrompida aparece como Links incompletos e nunca marca a varredura como parcial.

Cor. A cor pode dizer grupo, pasta de primeiro nível, tipo de arquivo, tamanho, data de alteração ou regras próprias. Grupo, pasta e tipo continuam em quatro vagas fixas, com o excedente no neutro. Tamanho e data usam uma rampa de cinco degraus de um tom só. Regras são até oito buscas por caminho, cada uma com uma das 18 cores da organização, e a primeira que combina dá a cor. As paletas são Segura, a padrão, Neon, Pastel e Monocromática. A paleta muda o tom das vagas e da rampa, nunca a cor de uma regra.

Os números das paletas saíram do validador da skill `dataviz`, com todos os pares e contra as superfícies #ffffff e #1c1c1e. Segura passa em daltonismo com delta E de 10,3 no claro e 8,5 no escuro, e em visão normal acima de 19. Neon troca índigo por roxo e lima por laranja e passa nos mesmos testes, com visão normal em 15,4 e 15,9. Pastel fica no piso de daltonismo no escuro, com 7,2, e as marcas ficam abaixo de 3:1 de contraste no claro, o que só vale porque a legenda, os rótulos e a busca dizem o mesmo que a cor. Monocromática não diz identidade por cor, e a legenda das categorias some. Nenhum conjunto de cinco ou mais cores da paleta compartilhada passa em todos os pares, por isso as vagas continuam quatro. As rampas passam na checagem ordinal nos dois temas.

Alternativas rejeitadas: desenhar o 3D com WebGL, por uma biblioteca como a `3d-force-graph`. Cada contexto WebGL disputa o mesmo teto dos terminais, que já perdiam contexto no Windows, e a biblioteca pesaria mais que o motor inteiro do grafo. Gerar mais tons para passar de quatro grupos, porque o validador mostra que o quinto tom confunde algum par e a cor nunca é o único jeito de saber o grupo. Um analisador sintático completo para cada linguagem, porque um extrator por linha com teto por arquivo basta para achar caminhos, e uma referência que não resolve para a lista não desenha nada.

Consequência: `docgraph_scan` ganha o argumento `scope`, e o `DocScan` ganha `scope`, `links`, `linksPartial` e `linksRead`. `links` são pares de posições na lista `docs`, ordenados, sem repetição e sem arquivo ligado a si mesmo, e a impressão digital passa a incluir o escopo e as ligações. Os comandos continuam fora da ponte do celular. O estado salvo por raiz guarda também a vista, o escopo, o modo de cor, a paleta, a profundidade dos Vizinhos, as ligações ligadas ou desligadas, as regras e as vagas de cada modo. Uma raiz nova herda da última gravada a vista, o escopo, o modo de cor, a paleta, a profundidade e as ligações; regras e vagas ficam na raiz em que nasceram. Entram duas dependências, `d3-hierarchy` 3.1.3, ISC, e `d3-force-3d` 3.0.6, MIT, que traz `d3-binarytree` e `d3-octree`, também MIT. Todas carregam só com o motor do grafo, quando a aba abre. O módulo do Rust tem 60 testes, um deles a medida de tempo, ignorado por padrão, e `check-docgraph.mjs` tem 49 verificações. São 72 chaves novas `terminal.docgraph.*` nos três idiomas, 191 no total. O documento canônico continua sendo `docs/arquitetura/16-grafo-da-documentacao.md`.

Prova em 06/11/2026, no modo de demonstração do navegador: as seis vistas desenharam nos temas claro e escuro sem erro na página, o Mapa, a Árvore, o Radial, os Blocos, os Vizinhos e o 3D também no caso de 980 arquivos e 1.123 ligações, e as quatro paletas, os seis modos de cor, as regras, o teclado e a profundidade dos Vizinhos, o giro e o deslocamento do 3D responderam como descrito. A conferência no app empacotado, lendo um projeto de verdade, fica para a validação da 0.6.0.

## 077 Broto pareado por QR lido pelo celular

Data: 06/11/2026.

Contexto: pelas decisões 059 e 063, o Broto pareia com um código `CIALAIB2.` gerado no hospedeiro e colado na janela do Broto, e a pessoa aprova no hospedeiro conferindo quatro dígitos. Isso pede ir ao hospedeiro, copiar o código e levar o texto até a outra máquina. O pedido foi ligar o Broto apontando o celular para um QR na tela do Broto, com confirmação no celular e no Broto. Duas regras continuam: o Broto só disca, nada escuta nele, e o celular nunca fala com o Broto pela rede.

Decisão: a janela do Broto ganha Ligar pelo celular. O serviço do Broto sorteia um segredo de 32 bytes e mostra um QR `CIALAIQ1.` com a chave pública do Broto, o segredo, a validade de 10 minutos, o nome e o sistema. O QR é de uso único. No celular, o menu de cada computador ganha Ligar um Broto, que abre a câmera, e o texto lido vai ao hospedeiro pela ponte do próprio celular, nos comandos `broto_qr_begin`, `broto_qr_state` e `broto_qr_decide`.

Do segredo, hospedeiro e Broto derivam por HKDF-SHA256, cada valor com o próprio rótulo, a chave de um onion temporário, o id e o segredo do pareamento e a chave de uma marca para a rede local. O hospedeiro publica o onion temporário com `ADD_ONION`, apontado para a mesma entrada do onion principal, e anuncia a marca por mDNS, os dois só enquanto o pedido vale. O Broto procura a marca na rede local e, sem ela, disca o onion temporário. Antes de cada nova tentativa pelo Tor, ele pede `SIGNAL NEWNYM`, porque o Tor não volta a procurar por 15 minutos um onion que não achou, e o Broto começa a discar antes de o celular ler o QR.

Na primeira conexão o Broto ainda não conhece a chave do hospedeiro: o TLS guarda a que recebeu, e daí em diante toda conexão do mesmo pareamento exige essa chave. O hospedeiro só aceita o pedido da chave de Broto que veio no QR. A cada tentativa o Broto manda um número novo de 32 bytes, e os dois lados calculam quatro dígitos sobre a chave do hospedeiro, a chave do Broto, o segredo e esse número. O celular mostra o nome, o sistema e os dígitos, com Confirmar e Recusar; a pessoa digita os dígitos no Broto, que confere sozinho e dá três tentativas. O token só sai quando o celular confirmou e o Broto conferiu, e o Broto só guarda o hospedeiro se a chave da resposta for a mesma do TLS. Depois disso, a conexão segue como no código colado, pelo onion principal e pelos candidatos.

Alternativas rejeitadas: o Broto publicar um onion para o hospedeiro discar, porque quebraria a regra de nada escutar no Broto. O QR levar o código `CIALAIB2.` do hospedeiro, porque o único caminho do hospedeiro até o Broto seria a tela, no sentido contrário ao da câmera. Comparar os dígitos com um botão de Confirmar em cada lado, porque deixa passar quem confirma sem olhar; digitar no Broto obriga a conferir. Dígitos só sobre o id e a chave do Broto, como no `ApprovalCode`, porque quem fotografasse o QR poderia gerar chaves de hospedeiro até repetir os dígitos.

Consequência: o código colado continua igual. O hospedeiro aceita no máximo dois QR ao mesmo tempo e lembra de cada QR lido até ele vencer, para recusar uma segunda leitura. O serviço do Broto ganha `broto.qr.begin`, `broto.qr.confirm` e `broto.qr.cancel`, e o estado dele ganha o campo `qr`. O sidecar do hospedeiro ganha `broto.qr.begin`, `broto.qr.state` e `broto.qr.decide`, fora do IPC que a IA alcança. Na ponte do celular, começar e responder pedem a sessão destravada pela biometria e acompanhar só lê; quem pede é sempre o aparelho que a borda provou na conexão, nunca um campo da página, e só esse aparelho responde ao pedido que abriu. Do Broto, o celular alcança só esses três comandos. Pelo Tor, o pareamento leva de dezenas de segundos a alguns minutos, o tempo de o onion temporário ser publicado; na mesma rede, a marca encurta para segundos. Os documentos `docs/broto/02-conexao.md`, `04-seguranca.md` e `05-interface.md` descrevem o fluxo, as ameaças e as telas.

## 078 Conexão do Android em segundo plano, imagem da sessão nos avisos e barra fixa do terminal

Data: 14/11/2026.

Contexto: os avisos das sessões só chegavam com o app na tela. No Android o módulo nativo parava o núcleo 120 s depois de o app ir para o segundo plano, e o sistema podia congelar o processo antes disso; no iPhone o sistema suspende o app em segundos. O pedido foi manter a conexão estabelecida até a pessoa fechar o app ou cancelar, trocar o ícone do aviso, que era o do Cialai, pelo ícone da sessão em branco sobre a cor dela, e fixar a barra inferior do terminal numa ordem nova, com o nome de cada botão ao segurar.

Decisão: no Android, ao ir para o segundo plano com um computador aberto, o módulo liga o `ConnectionService`, serviço em primeiro plano do tipo `connectedDevice`, com um aviso fixo que diz a que computador o celular está ligado e traz Desconectar. Ele segura o processo e a conexão direta até a volta ao app, o toque em Desconectar ou o app tirado dos recentes, pelo `stopWithTask`. Sem computador aberto, ou se o sistema recusar o primeiro plano, vale a parada de 120 s de antes. Desconectar para o núcleo como o prazo, e a volta ao app reabre o último computador. O módulo conta ao app `kept-alive` e `background-stopped`, e a volta só espera a reabertura do nativo quando ele de fato parou.

A página desenha a imagem de cada sessão: o ícone da sessão, o mesmo do card, em branco sobre um quadrado inteiro na cor clara dela, em PNG de 192 px. O retrato do Início leva cada imagem uma vez, pela chave `icone:#cor`, e cada sessão aponta a dela em `badge`. A casca não grava as imagens no disco. No Android o aviso sai pelo módulo nativo, com a imagem como ícone grande, o terminal em traço como ícone pequeno e a cor da sessão, e o toque abre a sessão pelo Intent. No iPhone a imagem vai anexada ao aviso e aparece como miniatura; o ícone do app continua no canto, porque o iOS não deixa trocar.

A barra do terminal fica fixa: Conversa, Esc, Colar, Teclado especial, Comandos rápidos, Interromper e Enter. Conversa tem fundo neutro, Interromper o vermelho do tema e Enter a cor da sessão. O toque curto executa; segurar mostra só o nome da função num balão acima do botão e nada acontece ao soltar; com mouse o nome aparece ao passar o cursor. A escolha das teclas da barra saiu das preferências do teclado.

Alternativas rejeitadas: no iPhone, manter a conexão viva fingindo chamada de voz ou áudio, que a revisão da Apple recusa. Push remoto pelo APNs ou pelo FCM, que exige guardar a chave da Ordinum num servidor, contra a conectividade sem servidor; o Mac não pode falar direto com o APNs sem levar essa chave em cada instalação. O Local Push Connectivity da Apple, que só vale em redes Wi-Fi cadastradas e depende de autorização, fica para depois. Desenhar a imagem no app, que pediria a geometria dos ícones nos dois sistemas, quando a página já tem os ícones, as cores e um canvas. O formato de notificação de mensagem do iOS, que a Apple reserva a apps de conversa.

Consequência: no Android, enquanto o app estiver aberto em segundo plano, a conexão continua e os avisos chegam, com o custo de bateria de uma conexão viva e o aviso fixo que o sistema exige. Alguns fabricantes encerram o serviço mesmo assim. A Play pede a declaração do serviço em primeiro plano no console. O iPhone segue sem avisos com o app suspenso. Página antiga não manda imagem, e o aviso sai sem ela. A ordem, as cores e o toque longo da barra foram conferidos no navegador, e o desenho da imagem no Chromium e no WebKit; o serviço, o aviso nativo e o anexo do iOS só ficam provados com o build nos aparelhos.

## 079 Retomada pelo id de cada terminal, com o Codex anunciando a própria conversa

Data: 15/11/2026.

Contexto: ao fechar e abrir o Cialai, cada terminal deveria voltar ao agente que rodava nele, com `claude --resume <id>` ou `codex resume <id>` e o id daquele terminal, mesmo com vários na mesma pasta. No Mac do usuário a retomada do Claude era recusada antes de digitar o comando: o app aberto pelo Dock tem `PATH=/usr/bin:/bin:/usr/sbin:/sbin`, o validador procurava o `claude` só nesse PATH mais `/opt/homebrew/bin` e `/usr/local/bin`, e o CLI estava em `~/.npm-global/bin`. No Windows o comando nunca era enviado, porque a leitura do prompt pronto exigia o shell como processo de primeiro plano e o Windows não tem esse grupo. Na conta padrão do Claude a linha definia `CLAUDE_CONFIG_DIR=~/.claude`, que faz o Claude procurar login e `.claude.json` dentro da pasta. As respostas automáticas do xterm às consultas do shell contavam como digitação e cancelavam a retomada. E o Codex desde a 0.163, servido pelo daemon compartilhado, ficava sem id, como registrado na decisão 055. Conferido no Codex 0.166: o processo do terminal não segura o rollout, o banco de logs liga a conversa à conexão do daemon e não ao processo, o registro de sessão do TUI não traz o id e o hook `SessionStart` não chegou com o ambiente do terminal. O que traz o id é o próprio Codex: ao sair, ele imprime `codex resume <id>` no terminal em que estava.

Decisão: a conversa detectada guarda o PATH do processo do agente, montado pelo shell do usuário, e a retomada procura o CLI nele antes do PATH do app, com a verificação de versão rodando no mesmo PATH para o `#!/usr/bin/env node` achar o node. A conta padrão do Claude volta com `CLAUDE_CONFIG_DIR` e `CLAUDE_PROFILE` removidos da linha; o Codex continua com `CODEX_HOME` da pasta padrão, que ele lê igual. No Windows o prompt ocioso vale como pronto, a mesma leitura do lançador de agentes. Um lote feito só de respostas do terminal, como posição do cursor, atributos, cores, modos, versão e foco, não conta como digitação. Na saída do app, o estúdio grava uma última amostra e, em cada terminal com um Codex interativo sem conversa provada, manda até três Ctrl+C, que interrompem o turno, armam a saída e saem, e espera até dois segundos pelo anúncio. O id anunciado vira a conversa guardada daquele terminal, com perfil, pasta, opções e PATH lidos do processo do Codex, e passa pela mesma validação da conversa no perfil antes de qualquer comando.

Alternativas rejeitadas: escolher a conversa pela pasta ou pela data, de novo rejeitado como na 055. Forçar `--no-daemon` em todo Codex aberto no Cialai, que muda o comportamento do Codex para quem não pediu. Instalar um hook do Codex que relatasse o id, que mexe na configuração e na confiança de hooks de cada perfil e, no teste, não recebeu o ambiente do terminal. Perguntar ao daemon qual conexão está em qual conversa, que depende de protocolo interno.

Consequência: a retomada do Claude passa a funcionar com o CLI fora das pastas padrão, e a do Codex com o daemon passa a ter id quando o app é fechado normalmente, inclusive pela atualização. Um fechamento à força, uma queda do app ou o desligamento do sistema não dão ao Codex a chance de anunciar, e esse terminal volta sem retomada. Fechar o app com Codex aberto leva até dois segundos a mais e encerra o Codex como o Ctrl+C da pessoa encerraria. A amostra final evita perder um `/clear` ou um agente aberto nos últimos cinco segundos. Testes cobrem o PATH guardado e a busca nele, a linha da conta padrão nos três shells, a leitura do anúncio entre cores, o Codex interativo separado dos subcomandos, as respostas do terminal, o prompt ocioso por sistema e dois terminais na mesma pasta guardando cada um o id que o seu Codex anunciou ao fechar o app. Em 15/11/2026 o CI passou nos três sistemas, e no app do macOS, aberto com o PATH do Dock e CLIs de teste fora dele, dois terminais na mesma pasta voltaram cada um à sua conversa, o do Codex pelo id anunciado ao fechar. O Windows e o Linux reais ainda não foram conferidos no app.

## 080 Permissão de rede local do macOS para o anúncio na rede

Data: 15/11/2026.

Contexto: um Broto no Windows ficou dez minutos procurando o Mac pelo QR, na mesma rede, e o celular mostrou o tempo todo "Esperando o Broto chamar o computador". O registro do túnel do Mac não tinha nada do Broto. O anúncio mDNS do Cialai não saía do Mac: o `dns-sd` não achava o computador na rede, só no loopback, e o teste ao vivo do anúncio falhou com `sendmsg: no route to host` para `224.0.0.251:5353`. Desde o macOS 15, sem a permissão de rede local do app responsável, todo envio multicast falha assim. O `Info.plist` do Cialai não trazia `NSLocalNetworkUsageDescription` nem `NSBonjourServices`, e a falha só aparecia no registro de depuração. Sem a marca na rede local, o Broto fica só com o onion temporário, e o teste ao vivo dele levou minutos, com uma tentativa parada noventa segundos sem buscar o descritor.

Decisão: o app do macOS declara `NSLocalNetworkUsageDescription`, com o texto em português, inglês e espanhol, e `NSBonjourServices` com `_cialai._udp`, para o sistema pedir a permissão na primeira vez. O anúncio passa a contar ao núcleo quando o sistema recusa o envio e quando volta a sair; enquanto recusado, tenta de novo a cada quinze segundos, para sair assim que a pessoa permitir. O estado do mDNS ganha `blocked`, com aviso no registro, e o diagnóstico avançado do desktop mostra onde liberar.

Alternativas rejeitadas: o Broto varrer a sub-rede atrás da porta direta, que vira varredura de rede. Ensinar ao Broto os endereços do computador pelo celular, que quebraria a regra de o celular nunca falar com o Broto pela rede.

Consequência: ao atualizar, o Mac pede "encontrar dispositivos na rede local" e, com o sim, o Broto pareado por QR acha o computador em segundos na mesma rede, e o celular também. Quem negou antes liga o Cialai em Ajustes do Sistema, Privacidade e Segurança, Rede Local. O código colado `CIALAIB2.` não depende do anúncio, porque leva os endereços do computador. Na cópia do app aberta como pelo Dock, o anúncio passou a sair pela rede Wi-Fi, enquanto o Cialai sem as chaves continuava só no loopback. Em 15/11/2026 o pareamento por QR foi provado com o Broto 0.2.0 numa VM Windows 11 na mesma rede do Mac, com o firewall ligado no perfil Público e bloqueando entrada: o sidecar desta versão, rodando com a permissão de rede local, recebeu o QR como a ponte do celular entrega, o Broto achou a marca pelo mDNS dois segundos depois, sem Tor, e o pareamento terminou pelo caminho direto assim que os dígitos foram digitados no Broto. Falta repetir com o celular real e o app empacotado.

## 081 Broto no Android, com a janela do desktop e alvo 28

Data: 06/12/2026.

Contexto: o usuário pediu uma versão do Broto compatível com Android. O documento 01 do Broto deixava o Android para uma fase seguinte, com o controle limitado ao que um app consegue. O núcleo Go do Broto compila para Android, mas sem CGO não resolve nomes, porque o Android não tem `/etc/resolv.conf`. A partir do alvo 29 o Android proíbe um app de executar programas da própria pasta, e a partir do 30 esconde as interfaces de rede. Na prova, o armazenamento compartilhado respondeu ENOSYS ao `flock`, e o app não consegue abrir `/` nem `/storage/emulated`, as pastas pai de `/system` e de `/sdcard`, o que derrubava a listagem e o envio de arquivos.

Decisão: um app próprio, `br.com.ordinum.cialai.broto`, em `apps/broto-android`. O serviço é o mesmo `cialai-broto serve`, compilado com CGO pelo NDK para usar o resolvedor do Android, empacotado como `libcialai_broto.so` para arm64, armv7 e x86_64 e executado como processo filho de um serviço em primeiro plano. Esse serviço reabre o processo se ele cair, segura a CPU, o Wi-Fi e o multicast do mDNS, e volta sozinho depois de ligar o aparelho ou atualizar o app. A janela é a mesma do desktop, `@cialai/ui/broto`, numa WebView, com uma ponte Java no lugar dos três comandos do Tauri. O alvo é o 28, como o do Termux, para a IA instalar e rodar programas em `~/bin` e o núcleo enxergar as interfaces. Na primeira abertura o app pede os arquivos do aparelho e a saída da economia de bateria. O executor de arquivos passa a listar uma pasta a partir dela mesma quando a pasta pai não abre, e a travar a transferência dentro do processo quando o sistema de arquivos não tem `flock`. O Tor entra só como reserva, o mesmo `tor-android` 0.4.9.11 do app do celular, rodando no processo do app: o serviço Go recebe a porta SOCKS no loopback e o `ControlSocket` por `--tor-socks` e `--tor-control`, procura o computador na rede local primeiro e só tenta o onion 15 segundos depois do QR, e passa ao caminho direto assim que ele responde. A porta SOCKS é escolhida pelo app antes de o Tor subir, porque o `TorService` lê essa porta como número e derruba o app se ela for um socket Unix. O que só um app Android faz chega ao terminal por comandos que o serviço grava em `~/bin` a cada partida e que falam com ele por um socket na pasta privada do app, aceito só da mesma conta. O primeiro é `broto-camera [front|back]`: tira a foto sem tela, com a câmera aberta pelo próprio serviço, grava em `DCIM/Broto` e imprime o caminho para a IA baixar. O Android mostra o aviso de câmera em uso. O `am start` não serve para isso, porque o sistema recusa abrir telas a partir da conta do app.

Alternativas rejeitadas: o Tauri para Android, que traria Rust e o NDK para a janela inteira sem ganho sobre a WebView. O alvo atual da Play, que cortaria a execução de programas baixados e a lista de interfaces. Um servidor DNS fixo no Go, que ignoraria o DNS privado e a VPN do aparelho. A distribuição pela Play, que exigiria o alvo novo.

Consequência: a IA do hospedeiro roda comandos, abre terminal com PTY de verdade, envia e baixa arquivos em `/sdcard` e lista `/system` num aparelho Android, com os poderes da conta do app; root só existe num aparelho com `su`. Listar `/` segue negado pelo próprio Android. O hospedeiro não muda: ele já mostra a plataforma que o Broto informa e usa o shell `/system/bin/sh` que o Broto declara. O Play Protect pode avisar que o app foi feito para uma versão antiga do Android. Um Broto Android em outra rede chega ao computador pelo onion do QR e depois segue pelo caminho direto, quando os dois lados conseguem abri-lo. O app fica cerca de 7 MB maior por arquitetura. Num aparelho com PIN, o Broto só volta depois do primeiro desbloqueio, porque o Android mantém os arquivos do app cifrados até lá. Em 06/12/2026 o APK de depuração foi provado nos emuladores Android 17 e Android 15 contra o hospedeiro de teste por stdio: pareamento colando o código, aprovação, exec, binário copiado para `~/bin` rodando pelo nome, listagem de `/system` e `/sdcard`, envio e download em `/sdcard/Download`, terminal em `/dev/pts`, Pausar e Retomar, Desconectar, Doze profundo com a tela apagada e volta sozinha depois de ligar o aparelho. No mesmo dia, um Redmi Note 13 com Android 15, numa rede diferente da do Mac, pareou pelo QR com o Cialai 0.7.2 empacotado em 40 segundos pelo onion, e `cialai broto rodar` respondeu em 1,5 segundo pelo Tor. O APK de release, assinado por uma chave própria do Broto Android guardada fora do Git, foi publicado no site como `downloads/broto/CialaiBroto_android.apk`, com o cartão Android e a soma SHA256 na página do Broto. A câmera foi provada no emulador; falta prová-la num aparelho físico.

## 082 Vários terminais numa sessão, em abas

Data: 20/12/2026.

Contexto: hoje cada sessão é um terminal só. A página tem um xterm, o Rust tem um PTY e a mesma tag liga os dois, como diz o documento 01: cada sessão é um shell numa pasta. Quem roda mais de um agente na mesma pasta abre uma sessão por agente, e a lista se enche de cards repetidos da mesma pasta. O Orca, da stablyai, agrupa vários terminais em abas dentro de cada worktree e mostra no card um ícone por agente, com o estado de cada um. O pedido foi trazer isso para o card do Cialai. Um protótipo navegável em `_INTERNO_ORDINUM/prototipos/abas-na-sessao`, fora do Git, mostrou o desenho no Mac e no celular, e o usuário aprovou em 20/12/2026.

Decisão: a sessão passa a ser a pasta e guarda nome, pasta, branch, conta e cor. Dentro dela ficam um ou mais terminais, cada um com a própria tag e, por ela, o próprio PTY, histórico, métricas e retomada do agente.

O card de uma sessão com um terminal fica igual ao de hoje. Com mais de um, o card mostra o estado do terminal mais urgente, com o nome dele embaixo, e uma fileira de chips com o ícone de cada terminal e um ponto de estado. A ordem de urgência é pede aprovação, erro, trabalhando, rodando e resposta nova ainda não vista. O clique no chip abre aquele terminal. CPU e memória somam os terminais. Modelo, contexto e plano saem do card e vão para a dica da aba e para o painel de arquivos.

A área do terminal ganha uma faixa de abas no topo do quadro, com ícone do agente, título, estado e botão de fechar. O título é o nome dado pela pessoa, ou o título que o agente escreve, ou a primeira mensagem, ou o nome do agente, nessa ordem. O botão de mais abre Claude Code, Codex ou Terminal na mesma pasta. Arrastar reordena, dois cliques renomeiam e o botão direito abre o menu da aba. Os atalhos não tiram nenhuma tecla que já tem dono: ⌘N segue como novo arquivo temporário, ⌘1 a ⌘9 seguem trocando a seção do app e ⇧⌘[ com ⇧⌘] seguem trocando de sessão. No Mac, ⌘T abre o menu do mais na sessão atual, que também oferece sessão nova em outra pasta, ⌘W fecha a aba em foco, ⌃Tab e ⌃⇧Tab andam entre as abas, ⌥⌘1 a ⌥⌘9 escolhem a aba e ⇧⌘T reabre a última aba fechada, retomando o agente pelo id. No Windows e no Linux vale o esquema Ctrl Shift da decisão 019, sem nenhum atalho novo em Ctrl Alt, que no Windows é o AltGr. A tabela completa e as colisões conferidas estão no documento 18. Fechar uma aba com agente trabalhando pede confirmação, e fechar a última aba fecha a sessão, também com confirmação. Pedir sessão nova numa pasta que já tem sessão aberta sugere abrir como aba dela.

No celular, o card mostra os mesmos chips, e o toque no chip abre aquele terminal. A tela da sessão ganha as abas em pílulas acima do terminal; deslizar o terminal troca de aba e segurar a aba abre renomear e fechar.

O armazenamento local passa da versão 2 para a 3. Cada sessão salva vira uma sessão com um terminal, cuja tag é o id antigo, e assim histórico e retomada continuam sem renomear arquivo nenhum. O Rust ganha o id da sessão no `TerminalPresentation`, para a página e o celular agruparem os terminais, e a tag continua sendo a chave de histórico, métricas e retomada.

Alternativas rejeitadas: uma tag para a sessão inteira com vários PTYs, que faria os terminais sobrescreverem histórico e retomada uns dos outros em `journal.rs`. Agrupar por worktree, como o Orca, que põe um conceito novo do Git no card; worktree pode entrar depois como opção ao abrir aba. Dividir a aba em painéis, que o próprio Orca desfaz no celular. Guardar o agrupamento só no navegador, que deixaria o celular sem saber quais terminais são da mesma sessão. Chip com o título escrito, que não cabe no card com mais de dois terminais.

Consequência: a frase do documento 01 passa a ser que cada sessão é uma pasta com um ou mais terminais. A mesma ordem de urgência vale para chips, card, sino e avisos. Precisam de revisão a adoção de PTY por tag em `syncSharedSessions`, as métricas por tag, o sufixo `:ia` do Broto e o retrato `DashboardSession` que a casca nativa lê para o Início, os Projetos e os avisos. Página e desktop vão juntos pela decisão 007, então só a casca nativa precisa aceitar os dois retratos. A chamada `pty_prune` passa a levar a tag de todos os terminais; se levar só os ids das sessões, o histórico da segunda aba em diante é apagado. A especificação de execução é o documento 18 e as tarefas são as ABA do roadmap.

Atualização em 21/12/2026, prevista para a 0.8.1 e ainda não implementada: a faixa de abas passa a aparecer em toda sessão local, mesmo com um terminal só, mostrando a aba única e o botão de mais ao lado. O dono do produto pediu depois de usar a 0.8.0, em que a faixa só aparece a partir da segunda aba e a primeira se abre por ⌘T ou pelo menu. O card com um terminal e a tela do celular não mudam. A sessão de um Broto segue sem faixa, porque tem um terminal só e não abre aba. Fechar a aba única continua fechando a sessão, com a mesma confirmação. A tarefa é a ABA-13 do roadmap.

Segunda atualização em 21/12/2026, prevista para a 0.8.1 e ainda não implementada: o estado de cada terminal no chip, na aba e na pílula passa a aparecer pela forma e pelo movimento, sempre na cor da sessão, e não mais pela cor de uma bolinha. O dono do produto pediu depois de usar a 0.8.0 com várias abas, em que não dava para saber qual terminal trabalhava, qual pedia ação e de qual vinha o som. Trabalhando, um arco na cor da sessão corre pela borda do chip. Pedindo ação mostra uma exclamação, entregou mostra um check e erro mostra um x, os três parados no canto do chip. As marcas foram escolhidas sobre o protótipo em `_INTERNO_ORDINUM/prototipos/chips-estado`. A tarefa é a ABA-17 do roadmap.

Terceira atualização em 21/12/2026, prevista para a 0.8.1 e ainda não implementada: a paleta do ⌘K passa a listar as sessões na mesma ordem de urgência dos chips e do card quando a busca está vazia. A lista é montada ao abrir e não se mexe com a paleta aberta. Com texto na busca nada muda. A tarefa é a ABA-19 do roadmap.

## 083 QR do pareamento como link que abre o app

Data: 20/12/2026.

Contexto: pela decisão 012, o QR do pareamento é o texto `CIALAI2.` lido pelo leitor dentro do app, e App Links e Universal Links ficaram para depois, porque outro app pode tomar o esquema `cialai://` no Android e o payload é uma credencial. Quem aponta a câmera do celular para o QR recebe só um texto, sem ação. O pedido foi que qualquer leitura do QR, pela câmera ou por outro leitor, abra o app do Cialai, e leve à loja quando o app não estiver instalado.

Decisão: o QR passa a ser `https://cialai.com.br/p#` seguido do payload `CIALAI2.`. O site publica `/.well-known/apple-app-site-association` e `/.well-known/assetlinks.json`; o app do iPhone declara `applinks:cialai.com.br` e o do Android um filtro de intent com `autoVerify` para o caminho `/p`. Com o app instalado, a câmera abre o app, que tira o payload do fragmento e segue o pareamento como se o leitor interno tivesse lido o QR. Sem o app, a página `/p` vê o sistema e manda para a App Store ou para o Play; num computador, explica como parear. O payload vai depois do `#`, parte que o navegador não envia ao servidor. O leitor interno aceita os dois formatos, o texto puro e o link. O QR `CIALAIQ1.` do Broto ganha o mesmo formato no caminho `/b`.

Alternativas rejeitadas: o esquema `cialai://`, que outro app pode registrar no Android e que a câmera não oferece sem o app instalado, o mesmo motivo da 012. Um link curto com o payload guardado num servidor, que contraria a conectividade sem servidor e põe a credencial fora dos aparelhos. Passar o payload pela instalação da loja, que exige serviço de terceiros.

Consequência: o App Link e o Universal Link verificados só abrem o app dono do domínio, o que responde ao risco que levou a 012 a recusar o link. Quem instala pela loja precisa ler o QR de novo, porque o fragmento não sobrevive à instalação. O QR cresce só o prefixo do domínio. Se o site sair do ar, a câmera não abre o app, mas o leitor interno continua lendo o mesmo QR. O desktop só passa a gerar o link depois que a versão do app que entende o link estiver nas duas lojas, porque o leitor das versões antigas só aceita o texto puro. O site ganha a página `/p` em três idiomas e os dois arquivos `.well-known`, publicados pela etapa site da release, e o perfil do iOS ganha o domínio associado. A página do link não carrega Google Analytics nem recurso de terceiros, e tira o fragmento da barra de endereço ao abrir. Um link nunca pareia sozinho: sempre para na tela de confirmação. Para quem ainda não tem o app, o site passa a fazer parte da base de confiança, o que antes nenhum servidor fazia; o `SECURITY.md` registra isso. A especificação de execução é o documento 18 e as tarefas são as QRL do roadmap.

Atualização em 20/12/2026: o desktop abre no QR em link já na 0.8.0, sem esperar o app novo nas duas lojas. O dono do produto apontou a câmera do iPhone para o QR de texto e o sistema ofereceu buscar `CIALAI2.…` no Google: um toque mandaria o payload inteiro, com o segredo, o endereço onion e os IPs, para a busca. No link o payload fica no fragmento, que nunca vai ao servidor, e a página `/p` não carrega Google Analytics nem terceiros. O custo aceito é o app 0.7 ou mais antigo, cujo leitor não reconhece o link; para ele o diálogo oferece Meu app não reconhece este QR, que volta ao texto puro enquanto o diálogo está aberto. No mesmo dia o QR do Broto passou a abrir no link `/b` no código, com a mesma saída, e os dois QR ganharam o desenho da marca com o mascote no centro, no mesmo QR de correção M de antes, descrito no documento 18.

## 084 Som quando um terminal termina fora da vista

Data: 20/12/2026.

Contexto: o card e o sino mostram quando uma sessão termina ou pede atenção, mas só para quem está olhando a lista. Com várias abas pela decisão 082, ou com outro app na frente, a resposta de um agente chega sem ninguém perceber. Hoje o Cialai não toca som nenhum: `signalAttention` marca a sessão que não está na frente e o celular recebe o aviso. O pedido foi um aviso sonoro ao fim de um prompt quando a pessoa está em outra tela ou em outro prompt, com opção de desligar nas preferências.

Decisão: o desktop toca um som curto quando um terminal passa a resposta entregue, pede aprovação ou erro e não está sendo visto. Visto quer dizer aba ativa da sessão aberta, com a janela do Cialai em foco; outra aba, outra sessão, janela minimizada ou outro app na frente contam como fora da vista. Cada estado tem um som próprio, gerado pelo Web Audio da página, sem arquivo de áudio: dois toques subindo para resposta entregue, três para aprovação e dois descendo para erro. O fim de um comando comum, como `npm test`, toca o som de resposta entregue. Sons dentro do mesmo segundo viram um só. Preferências ganha a seção Avisos, com Som quando um terminal terminar ligado por padrão, a escolha por estado, o volume e um botão para ouvir cada som. Na página do celular vale a mesma regra enquanto o app está na frente, com a opção desligada por padrão. Com o app em segundo plano o aviso é o nativo da decisão 078, que hoje sai mudo no iPhone, porque a permissão é pedida sem som; ligar o som desse aviso é a tarefa ABA-11, com prova em aparelho. O sino do terminal e os avisos por OSC continuam sem som.

Alternativas rejeitadas: o som da notificação do sistema, que depende de a notificação estar ligada no macOS e no Windows e não muda por estado. Tocar também com a aba na frente, que repete o que a pessoa já vê. Um arquivo de som empacotado, que pesa no app sem ganho sobre três tons gerados.

Consequência: a regra de vista é a de `isViewed`, estendida à aba e, no celular, à tela do terminal, porque hoje a lista mantém a última sessão aberta como vista. O contexto de áudio só existe enquanto há som, para não pesar no app parado. A Barra de IA continua sem som, pela regra do documento 15. O som segue o volume do sistema e não substitui o aviso do celular. O protótipo em `_INTERNO_ORDINUM/prototipos/abas-na-sessao` toca os três sons e tem a preferência. A especificação de execução é o documento 18 e as tarefas são ABA-10 e ABA-11.

Atualização em 21/12/2026, prevista para a 0.8.1 e ainda não implementada: o som ganha quatro acontecimentos e passa a ser personalizável. O dono do produto pediu depois de usar a 0.8.0. Os acontecimentos novos são agente começou a trabalhar, sino do terminal, aviso mandado pelo programa por OSC e terminal desconectado. Os quatro nascem desligados no computador. Na página do celular, que tem um interruptor só para o som, eles não tocam nesta versão. Os três da 0.8.0 seguem como estão. Cada um tem um som próprio do Cialai, gerado como os outros, e valem as mesmas regras de vista e contra barulho. Com isso, a frase acima que deixa sino e OSC sem som vale só para a 0.8.0. Em cada um dos sete acontecimentos a pessoa escolhe entre o som do Cialai e um arquivo de áudio dela, de até 10 s. O arquivo é convertido para WAV pelo Rust na hora da escolha e guardado na pasta de dados do app, então tocar não depende do formato original. São aceitos WAV, MP3, FLAC, Ogg Vorbis e AIFF, os mesmos nos três sistemas; AAC e Opus ficam fora da 0.8.1, e formato fora da lista é recusado com aviso. O arquivo próprio vale no computador; a página do celular segue com os sons do Cialai. A alternativa rejeitada em 20/12/2026, um arquivo de som empacotado, continua rejeitada: o arquivo é da pessoa e não pesa no instalador. No Linux as duas dependem da correção do AppImage, que na 0.8.0 fecha ao tocar um som no Arch e no Ubuntu 24.04 ou mais novo, pelo relato do PR 5. Essa correção é a ABA-16, e é por ela que a conversão fica no Rust: o webview do AppImage corrigido só lê WAV. As tarefas são ABA-14, ABA-15 e ABA-16 do roadmap e a especificação está no documento 18.

Segunda atualização em 21/12/2026, prevista para a 0.8.1 e ainda não implementada: estar à vista passa a pedir também interação recente. O terminal só conta como visto se houve tecla, clique, toque ou rolagem na janela do Cialai nos últimos 180 s. Hoje a janela em foco basta, e com a pessoa longe da mesa o som não toca e o celular não avisa. A regra vale para tudo que lê `isViewed`: o som, a marca de atenção e o `viewed` que vai ao celular. Quem fica olhando o terminal por mais de 180 s sem tocar em nada ouve o som, e esse efeito é aceito. A tarefa é a ABA-18 do roadmap.

## 085 Computador acordado enquanto um agente trabalha

Data: 21/12/2026.

Contexto: um turno longo de agente morre quando o computador dorme por inatividade. O Cialai já segura o repouso enquanto há celular conectado, pela opção Manter acordado com celular conectado, que nasce desligada. Sem celular conectado não há proteção, e é o caso de quem deixa o agente trabalhando e sai da mesa.

Decisão: prevista para a 0.8.1 e ainda não implementada. O Cialai passa a pedir ao sistema que não durma por inatividade enquanto pelo menos um terminal local tiver o turno do agente ocupado. A vigília é a mesma de hoje: a tela pode apagar, e a tampa, o botão de energia e o comando de repouso continuam valendo. Turno esperando aprovação não segura a máquina. A vigília solta em até 30 s depois do último turno ocupado e deixa de contar um terminal sem saída por 30 minutos. Preferências ganha uma opção própria, independente da do celular. O padrão dessa opção segue em aberto no documento 18.

Alternativas rejeitadas: manter o computador acordado o tempo todo com o Cialai aberto, que gasta bateria sem motivo. Segurar também a tela, que não é preciso para o agente trabalhar. Contar o turno em espera, que prenderia a máquina a noite toda diante de um pedido de aprovação.

Consequência: `tunnel/awake.rs` ganha uma segunda razão de vigília, com assertiva própria. O estado do turno precisa chegar ao Rust também com a janela escondida. Só terminais locais contam, porque o Broto é outra máquina. A tarefa é a ABA-20 do roadmap e a especificação está no documento 18.

## 086 Trabalho do agente em segundo plano conta como trabalhando

Data: 21/12/2026.

Contexto: o agente pode fechar o turno e deixar trabalho rodando em segundo plano, como um shell, um subagente ou um comando longo. O Claude Code mostra isso como `done 18:12 · 1 shell still running`, e o arquivo de estado dele passa a dizer `idle`. O Cialai lê só esse arquivo, então mostra entregou, toca o som de entregue e solta a vigília da decisão 085 com o trabalho ainda rodando. O caso que motivou foi uma transcrição de 77 minutos deixada em segundo plano, que o card mostrava como entregue.

Decisão: um terminal de agente com trabalho em segundo plano vivo fica no estado trabalhando, com o arco na borda do chip, mesmo com o turno fechado. Vale para o chip, a aba, a pílula do celular, o card, a ordem de urgência, a paleta, os sons e a vigília. Entregou só aparece quando o turno fechou e nada resta em segundo plano. Pede aprovação e erro seguem acima na ordem de urgência.

Alternativas rejeitadas: uma marca própria para segundo plano, porque para quem olha o agente ainda está trabalhando e a forma de cada estado já foi fechada na ABA-17. Seguir só o arquivo de estado do agente, que é o defeito de hoje. Contar qualquer processo filho do agente, que prenderia o estado por causa dos servidores MCP abertos com a sessão.

Consequência: o Rust passa a cruzar o turno do agente com a árvore de processos do terminal, que já mede para o CPU do card, com o estado `shell` que o Claude Code passou a gravar e com o registro da conversa do Codex. Um servidor deixado rodando pelo agente não prende o estado nem a máquina: a regra de descarte foi fechada em 27/12/2026 e está no documento 18, junto do que foi medido em cada agente. A vigília da decisão 085 ganha um teto próprio de 4 horas para o segundo plano. A tarefa é a ABA-23 do roadmap.

## 087 Executável do túnel barrado diz o motivo

Data: 27/12/2026.

Contexto: em 23/12/2026 um usuário com Windows 11 Pro e a 0.8.1 teve o `cialai-tunnel.exe` posto em quarentena pelo Microsoft Defender, com o nome `Trojan:Win32/Cloxer`. O QR deixou de ser gerado, a tela não dizia por quê e o registro recebeu 4.517 linhas iguais em três dias. Restaurar o arquivo resolveu. Os registros recebidos em 28/12/2026 mostram que o túnel rodava desde 21/12 quando foi morto, e que o SHA 256 anotado pelo Defender é o do executável publicado. O arquivo não foi trocado depois da publicação. Falso positivo continua sendo hipótese até a Microsoft responder.

Decisão: o supervisor separa dois impedimentos da falha comum. `tunnel_missing` é o arquivo que sumiu, e `tunnel_blocked` é o arquivo que o sistema se recusa a abrir. O motivo aparece no lugar do QR e no painel de acesso, com os passos para restaurar no Windows e um botão que abre a Segurança do Windows. Um aviso curto sai na tela uma vez por bloqueio e outro quando a conexão volta. O registro recebe uma linha por mudança, não por tentativa. O arquivo ausente é procurado a cada 5 s, sem gastar o limite de reinícios, e o barrado é tentado a cada 30 s.

Alternativas rejeitadas: criar uma exclusão no Defender pelo Cialai, porque um programa não deve se isentar do antivírus. Restaurar o arquivo sozinho a partir de uma cópia, que é o comportamento que um antivírus procura. Afirmar na tela que foi engano do antivírus, porque o Cialai não tem como saber.

Consequência: o texto diz que o Windows pode ter bloqueado e manda restaurar só quem instalou pelo site oficial. Os executáveis em Go do Windows passam a trazer nome, empresa e versão, gerados no build por `tools/windows-version-resource.mjs`, para a pessoa reconhecer o arquivo no Histórico de proteção. O teste `a_quarantined_running_sidecar_warns_once_and_returns_when_restored` repete a sequência do relato e passou no macOS em 28/12/2026. No Windows 11 da máquina virtual, em 28/12/2026, com a 0.9.0 instalada, o processo foi morto e o arquivo tirado do lugar: o aviso entrou no lugar do QR, o botão abriu a Segurança do Windows, o registro ganhou uma linha e, com o arquivo de volta, o túnel subiu em 0,6 s e o QR apareceu na mesma janela. Com a execução proibida por permissão o aviso foi o mesmo, e o túnel voltou depois de liberado. No app do macOS, no mesmo dia, o ensaio achou um defeito: aberto durante o bloqueio, o quadro lia a rede do processo morto como pronta e ficava em "Gerando código" depois da volta. A rede guardada na tela passou a cair junto com o processo, com teste, e o QR voltou nos dois casos, com o quadro aberto antes e durante o bloqueio. A versão corrigida passou no Windows e no Linux. Quem tirou o arquivo foi um roteiro de teste, não o Defender. A mudança avisa e recupera, mas não impede o Defender de acusar o arquivo.

## 088 Assinatura do Windows pela SignPath Foundation

Data: 27/12/2026.

Contexto: o Windows sai sem Authenticode, e o pipeline só sabe assinar pelo Azure Trusted Signing, hoje Azure Artifact Signing. A documentação da Microsoft lista os países aceitos para certificado de confiança pública, e o Brasil não está entre eles. A região Brazil South aparece na lista de regiões, mas isso só define onde o recurso é criado. Nenhum segredo do Azure chegou a ser cadastrado.

Decisão, aprovada em 28/12/2026: pedir a assinatura gratuita da SignPath Foundation para projetos de código aberto. O Cialai atende ao que os termos pedem: licença Apache 2.0, versões publicadas, manutenção ativa e build no GitHub Actions em máquina hospedada por eles.

O que muda para quem instala: o Windows mostra SignPath Foundation como editor, e o nome Cialai aparece como produto. Quem quiser ver Ordinum como editor precisa comprar um certificado OV, com custo anual e validação da empresa.

O que os termos exigem do projeto: página de política de assinatura ligada ao site e à página de download, com o crédito à SignPath, os papéis da equipe e a política de privacidade; autenticação em duas etapas para todos da equipe; aprovação manual de cada versão; `tor.exe` fora da assinatura, porque é binário de outro projeto.

Limite conhecido: a assinatura ajuda na reputação do SmartScreen e identifica quem publicou, e não garante que um antivírus nunca acuse o arquivo. O pedido de revisão à Microsoft segue necessário a cada detecção.

Equipe declarada na política: `focoamorim` como responsável e aprovador, e `viniciusdiniz21` como segunda pessoa, autor e revisor. Em 28/12/2026 a equipe `demae` deixou de ter escrita neste repositório.

Consequência: a integração com o `release.yml` espera o aceite, porque os identificadores do projeto e o formato aceito para o instalador NSIS só se conhecem depois dele. O preparo está em [release-v1.md](../engenharia/release-v1.md) e a tarefa é a SEG-3 do roadmap.
