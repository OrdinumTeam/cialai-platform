# Abas na sessão, som de aviso e QR como link

Este documento é a especificação de execução das decisões 082, 083 e 084 para a próxima versão depois da 0.7.3, prevista como 0.8.0. Ele diz o que construir, onde mexer, em que ordem, o que medir e o que não pode piorar. O estado da implementação está na tabela abaixo. As decisões estão no documento 12 e as tarefas nas frentes ABA e QRL do documento 11. O protótipo navegável aprovado em 20/12/2026 fica em `_INTERNO_ORDINUM/prototipos/abas-na-sessao`, fora do Git, e é a referência visual.

Os números de linha citados foram conferidos no código da 0.7.3 em 20/12/2026. Eles servem para achar o lugar e envelhecem; o nome da função vale mais que o número.

## Estado em 21/12/2026

| Item | Estado | Limite atual |
| --- | --- | --- |
| Abas na sessão | Implementado na 0.8.0 | Homologado no macOS, no Windows e no Linux. No celular, a tela da sessão vem do computador; a casca nativa mostra a contagem de abas e abre a aba certa pelo aviso |
| Som de aviso | Implementado na 0.8.0 | Provado no macOS por gravação da saída do app. O som do aviso nativo com o celular em segundo plano segue sem prova em aparelho |
| QR como link | Site, app e desktop implementados; link como padrão desde a 0.8.0 | O diálogo abre no QR em link, porque a câmera do iPhone, diante do QR de texto, oferece buscar o código inteiro no Google. Meu app não reconhece este QR volta ao QR de texto para o app 0.7 ou mais antigo. O QR do Broto abre no link `/b` no código, QRL-5, com a mesma saída, e chega às pessoas com a próxima release do Broto. Os dois QR têm o desenho da marca, com o mascote no centro. A leitura do link pela câmera de um aparelho físico segue sem prova |
| Medição com muitas abas | Medida na 0.8.0 | Cópia isolada no macOS, tudo parado, medida igual nas duas versões: nove terminais gastam o mesmo que na 0.7.3, na frente e atrás. 36 terminais em seis sessões de seis abas ficam abaixo de 2% em cada processo com a janela na frente e somam 0,5% atrás. A página com 36 terminais não chega ao dobro da medida com nove, e abrir e fechar 30 abas no app volta à base. Faltam três sessões de três abas e a 0.7.3 ao lado no cenário com um agente trabalhando fora da tela |

## As quatro regras desta entrega

Toda escolha abaixo responde a uma destas regras. Quando duas brigarem, vale a ordem da tabela.

| Regra | O que exige | Como se prova |
| --- | --- | --- |
| Segurança | O celular não ganha comando novo. Todo dado novo é validado no Rust. O código do pareamento nunca chega a um servidor. Um link nunca pareia sozinho | Testes da lista permitida e dos validadores, captura de rede na página do link |
| Compatibilidade | Quem não usa abas não percebe mudança: mesmo card, mesmo histórico, mesma retomada, mesmos atalhos | A suíte atual passa inteira antes de existir qualquer tela nova |
| Otimização | O Cialai parado gasta o mesmo que na 0.7.3. O custo cresce com o que está na tela, não com o que está aberto | Medição na cópia isolada, antes e depois, com a mesma carga |
| Velocidade | Trocar de aba, abrir aba e abrir o app não ficam mais lentos que trocar de sessão, abrir sessão e abrir o app hoje | Tempos medidos no mesmo roteiro, antes e depois |

## Parte 1, abas na sessão

Decisão 082. Tarefas ABA-1 a ABA-9 e ABA-12.

### Modelo

Hoje a sessão é o terminal: `createSession`, em `packages/ui/src/terminals/runtime.js:532`, monta um objeto só com os dados da pasta e os do terminal misturados. A mudança separa os dois.

| Objeto | Fica com |
| --- | --- |
| Sessão | `id`, `cwd`, `name`, `customName`, `subtitle`, `color`, `icon`, `pinned`, `collapsed`, `createdAt`, `editor`, `explorer`, `browser`, `docgraph`, a lista ordenada de terminais, o terminal ativo e a pilha de abas fechadas |
| Terminal | `id`, que é a tag, o id da sessão, `title`, `customTitle`, o agente pedido na criação, e tudo que hoje é do PTY e do xterm: `term`, `fit`, `search`, `webgl`, `host`, `ptyId`, `pid`, `status`, `exitCode`, `activity`, `agentTurn`, `attention`, `saved`, `resumeState`, `viewport`, `replaying`, `restoring`, `shownMetrics`, contadores de saída e temporizadores |

Os campos que eram ambíguos ficam assim.

| Campo | Destino | Motivo |
| --- | --- | --- |
| `attention` | Terminal | Nasce de um terminal: sino, OSC, fim de trabalho, saída. A sessão mostra o mais urgente |
| `presentation` | Terminal | Já é publicada por PTY em `pty_presentation` |
| `activity.shellCwd` | Terminal | O explorador segue o terminal ativo da sessão |
| `deviceId`, `brotoName` | Terminal | Vêm do PTY. A sessão de um Broto continua com um terminal só |

Identificadores:

* O primeiro terminal de cada sessão usa como tag o próprio id da sessão. É isso que mantém histórico e retomada das sessões antigas.
* Cada terminal seguinte recebe `t_` mais o mesmo gerador de `newId`. O resultado cabe na regra `valid_tag` do `journal.rs`, letras, números, sublinhado e hífen, de 1 a 80 caracteres.
* Uma tag nunca muda e nunca é reaproveitada. Renomear aba muda só o título.

Não há limite de abas por sessão. O card mostra até cinco chips e resume o resto num contador.

### Estado do card e ordem de urgência

A sessão mostra o terminal mais urgente. A ordem é uma função pura, num módulo próprio, usada pelo card, pelos chips, pelo sino, pela Barra de IA e pelo retrato do celular.

| Posição | Estado | De onde vem |
| --- | --- | --- |
| 1 | Pede aprovação | Turno do agente em espera |
| 2 | Erro | `attention` de erro ou saída com código diferente de zero |
| 3 | Trabalhando | Turno do agente ocupado |
| 4 | Rodando | Processo em primeiro plano que não é agente |
| 5 | Resposta nova | Turno entregue ou trabalho terminado, ainda não visto |
| 6 | Parado | Todo o resto |

O estado nunca vem do título. O título de um terminal é texto que qualquer programa escreve.

### Armazenamento e migração

A versão 3 mora numa chave nova, `cialai_terminals_v3`, e `cialai_terminals_phone_v3` no celular, e é a fonte da verdade. A chave de antes, `cialai_terminals` e `cialai_terminals_phone`, continua na versão 2 como espelho, para quem voltar para a 0.7.x.

| Passo | Regra |
| --- | --- |
| Formato | Cada sessão ganha `terminals`, com `id`, `title`, `customTitle` e o agente pedido, na ordem das abas, e `activeTerminalId`. A versão 3 guarda em `mirror` o hash do espelho gravado junto |
| Conversão | Cada sessão da versão 2 vira uma sessão com um terminal de id igual ao da sessão. A primeira abertura da 0.8 lê a chave de antes, na versão 2 da 0.7.x, e grava as duas chaves |
| Espelho | A cada gravação, a chave de antes recebe a versão 2 com o mesmo texto que a 0.7.x gravaria: cada sessão leva a aba de tag igual ao id dela enquanto essa aba estiver aberta, e senão a primeira da fileira. O espelho é gravado antes da versão 3 |
| Reconciliação | Espelho com hash diferente do guardado na versão 3 foi mexido depois, por uma 0.7.x ou por uma gravação interrompida. A 0.8 reconcilia: sessão que sumiu do espelho foi fechada e sai; sessão nova do espelho entra com uma aba; sessão que continua mantém as abas da versão 3 e recebe do espelho nome, cor, ícone, ordem e os demais campos. Seleção e pastas recentes vêm do espelho. Nenhuma sessão que está em um dos dois lados some sem a pessoa ter fechado |
| Cópia de segurança | Não existe mais. Ela só servia porque a versão 3 ocupava a chave da 0.7.x, e o espelho resolve isso |
| Voltar para a 0.7.x | A 0.7.x abre todas as sessões pelo espelho, cada uma com uma aba. O `pty_prune` da 0.7.x leva só os ids que ela conhece, então o histórico e a retomada das abas extras são apagados do disco por ela. É o limite aceito de quem volta de versão: ao voltar para a 0.8, essas abas reabrem sem histórico |
| Leitura tolerante | Uma entrada inválida é descartada sozinha, com registro no log, e as outras sessões abrem |
| Versão desconhecida | Nunca é sobrescrita, em nenhuma das duas chaves. Na chave da versão 3 só cabe a versão 3 |
| Apagar histórico | `pty_prune` só roda depois de uma leitura inteira: sem versão desconhecida, sem texto ilegível e sem entrada descartada em nenhuma das duas chaves. Na dúvida, o histórico fica no disco |
| Chave de teste | A versão 3 gravada na chave de antes, por uma compilação de teste da 0.8, migra para a chave nova na abertura, e o espelho é regravado |
| Verificador | `tools/check/ui-extraction.mjs` confere as duas chaves, a ordem de gravação e a trava do `pty_prune` |

O histórico no disco não muda: `journal.rs` continua gravando `<tag>.log` e `<tag>.json`, com o mesmo corte de 2 MB para 1 MB.

Armadilha que apaga dado: `restoreDisconnected` chama `pty_prune` com `state.order`, a lista de sessões, em `runtime.js:1014`. Com abas, essa chamada precisa levar todas as tags de todos os terminais, incluindo as da pilha de abas fechadas. Se continuar levando só os ids das sessões, o histórico da segunda aba em diante é apagado a cada abertura do app. Esse caso tem teste próprio.

### Rust

| Ponto | Mudança |
| --- | --- |
| `pty_spawn` | Ganha o argumento opcional `session`. O id da sessão nasce junto com o PTY, e os outros clientes nunca veem um terminal sem dono entre a criação e a apresentação |
| `TerminalPresentation`, em `terminal.rs:152` | Ganha `session`, `order` e `title`, cada um com `#[serde(default)]`, porque a estrutura recusa campo desconhecido. A validação entra junto da atual, em `terminal.rs:1580` |
| Validação | `session` segue a regra de `valid_tag`. `title` tem até 80 caracteres, sem caractere de controle e sem marca de direção de texto. `order` é um inteiro pequeno |
| `pty_metrics` | Sem mudança de contrato. O custo cresce por PTY, porque cada um tem a árvore de processos percorrida, e por isso entra na medição |
| Barra de IA | `focus_session` devolve `ptyTag`, e `DesktopApp.jsx:231` chama `selectSession` com ele, supondo que tag e sessão são a mesma coisa. Passa a existir `revealTerminal`, que acha a sessão dona da tag, seleciona a sessão e ativa a aba |
| Lista permitida da ponte | Não cresce. Criar aba é `pty_spawn`, fechar é `pty_kill` com `pty_forget`, renomear e reordenar é `pty_presentation` |

Adoção de PTY em `syncSharedSessions`, `runtime.js:1881`: a ordem continua sendo `ptyId`, depois tag. Uma tag desconhecida com `session` conhecida entra como aba daquela sessão. Sem `session`, vira sessão própria com id igual à tag, como hoje, o que cobre o Broto e clientes antigos. Um terminal só se junta a uma sessão do mesmo aparelho: terminal com `deviceId` nunca entra numa sessão local.

Broto: as tags `broto:<aparelho>:ia` e `broto:<aparelho>:<remoto>` continuam como estão e cada uma segue como sessão de um terminal. Agrupar os terminais de um Broto num card só é candidato para depois, não desta entrega.

### Interface no computador

O comportamento visível está na decisão 082 e no protótipo. Aqui ficam as regras de construção.

| Peça | Regra |
| --- | --- |
| Card com um terminal | Sai igual ao de hoje, no mesmo HTML. `check-session-card.mjs` passa sem alteração nos casos atuais |
| Card com vários | Linha de estado do terminal mais urgente, o nome dele embaixo, e a fileira de chips. CPU e memória somam os terminais |
| Faixa de abas | Dentro do quadro do terminal, em `WorkArea.jsx`. Só aparece com mais de um terminal ou quando a pessoa pede uma aba |
| Título da aba | Nome dado pela pessoa, ou título escrito pelo agente, ou primeira mensagem, ou nome do agente, nessa ordem. Sempre como texto, nunca como HTML |
| Explorador, editor, navegador e grafo | Continuam da sessão. O explorador segue o `shellCwd` do terminal ativo |
| Busca na saída | Usa o `search` do terminal ativo |
| Soltar arquivo no card | Entrega ao terminal ativo |
| Fechar aba | Pede confirmação com processo em primeiro plano, como `requestCloseSession` faz hoje. A última aba fecha a sessão |
| Reabrir aba | Pilha de até 10 abas fechadas, só na memória. A aba fechada mata o PTY mas mantém histórico e retomada até sair da pilha ou o app fechar |
| Evento atrasado | Um evento de PTY que chega depois do fechamento não ressuscita a aba. A tag fechada fica numa lista de lápides até o PTY sumir da lista do Rust |
| Pasta já aberta | Pedir sessão nova numa pasta que já tem sessão oferece abrir como aba dela |

### Atalhos

O protótipo usava ⌘N, ⌘1 a ⌘9 e ⇧⌘[ com ⇧⌘] para as abas. No app essas teclas já têm dono, conferido em `desktop/menu.js` e `terminals/shortcut-actions.js`: novo arquivo temporário, seções do app e troca de sessão. A tabela abaixo não tira nenhuma delas do lugar.

| Ação | Hoje | 0.8.0 no macOS | 0.8.0 no Linux e no Windows |
| --- | --- | --- | --- |
| Novo | ⌘T abre o seletor de sessão | ⌘T abre o menu do mais na sessão atual, com Claude Code, Codex, Terminal e Nova sessão em outra pasta, cada item com uma letra. Sem sessão aberta, abre o seletor como hoje | Ctrl Shift T, mesma regra |
| Novo arquivo temporário | ⌘N | Sem mudança | Sem mudança |
| Fechar | ⌘W fecha a aba do editor e depois a sessão | Com um terminal, igual a hoje. Com vários, fecha a aba do editor se o foco está no editor, senão a aba do terminal | Ctrl Shift W, mesma regra |
| Fechar janela | ⇧⌘W | Sem mudança | Sem mudança |
| Aba seguinte e anterior | Não existe | ⌃Tab e ⌃⇧Tab | Ctrl Tab e Ctrl Shift Tab |
| Sessão seguinte e anterior | ⇧⌘] e ⇧⌘[ | Sem mudança | Sem mudança |
| Aba por número | Não existe | ⌥⌘1 a ⌥⌘9 | Fora da primeira entrega |
| Seção do app | ⌘1 a ⌘9 | Sem mudança | Sem mudança |
| Reabrir aba fechada | Não existe | ⇧⌘T | Pelo menu do mais e pela paleta |

Duas regras guiam as colunas do Linux e do Windows. Ctrl Shift T já é a variante segura de ⌘T dentro do terminal, então não pode ser também reabrir aba. E Ctrl Alt com letra ou número é o AltGr no Windows, que em teclado ABNT2 e internacional digita caractere, então nenhum atalho novo usa essa combinação.

⌃Tab precisa de prova no WKWebView, no WebView2 e no WebKitGTK antes de entrar: a tecla tem que chegar à página e não ao xterm.

### Celular

| Peça | Regra |
| --- | --- |
| Lista | `PhoneSessionCard` mostra os mesmos chips. O toque no chip abre aquele terminal |
| Tela da sessão | Abas em pílulas acima do terminal. `PhoneTerminal` passa a usar a tag do terminal como `key` |
| Deslizar para trocar | Entra no tratador de toque que já existe, em `runtime.js:410`, que hoje lê só o eixo vertical e cancela todo `touchmove`. O eixo é decidido nos primeiros 10 px; horizontal só vale com deslocamento de 64 px ou mais e fora de 24 px das bordas, que são do gesto de voltar do Android |
| Segurar a aba | 480 ms abre renomear e fechar, no mesmo padrão dos 450 ms da barra de teclas |
| Tamanho do terminal | A concessão de vista é por conexão e dura 45 s. Trocar de aba solta na hora a concessão da aba anterior, para o computador recuperar o tamanho dela |
| Biometria | O nível `terminal` continua por PTY: cada aba pede uma vez por desbloqueio. Fechar aba é nível `action` e pede sempre. Nada é afrouxado |
| Retrato para a casca nativa | `DashboardSession` ganha o campo opcional `terminals`. Os campos atuais da sessão passam a levar o resumo do terminal mais urgente |
| Avisos | A chave que evita repetição ganha a tag do terminal. O aviso continua um por sessão, e o texto diz qual aba |

Compatibilidade entre versões. A página e o desktop sempre andam juntos, pela decisão 007. Só a casca nativa pode estar em outra versão.

| Casca nativa | Desktop | Resultado |
| --- | --- | --- |
| Antiga | 0.8.0 | Ignora `terminals`, que é campo desconhecido, e mostra o resumo da sessão. A página dentro dela já tem as abas |
| Nova | 0.7.x | Não recebe `terminals` e trata cada sessão como um terminal |

Um campo conhecido com formato errado derruba o retrato inteiro, em `messages.ts:229`. Por isso `terminals` entra como opcional e com teste de formato dos dois lados.

### Otimização e velocidade

A 0.7.3 levou o Cialai parado para menos de 1% de CPU. As regras abaixo são as que mantêm isso com quatro vezes mais terminais.

| Regra | Por quê |
| --- | --- |
| Nenhum evento novo sem id | Um evento `sessions` não tem id e redesenha todos os cards. Abrir, fechar, renomear, reordenar e trocar de aba emitem um evento com o id da sessão |
| Chip e aba assinam o próprio terminal | A saída de uma aba não redesenha as outras nem o card vizinho |
| Comparar o texto antes de redesenhar | O card já faz isso com `shownMetrics`, em `runtime.js:1470`. O resumo da sessão só emite quando o que aparece muda |
| Um relógio por assunto | O tempo decorrido de todas as abas usa o temporizador único que já existe, em `runtime.js:1495` |
| Nenhum laço por terminal | Métricas, uso do plano e lista compartilhada continuam em uma leitura para todos, nos ritmos de `cadence.js`: 2 s em uso, 10 s parado, 6 s com a janela escondida |
| WebGL só na aba à vista | Como hoje: a aba estacionada não carrega WebGL |
| Trocar de aba não recria nada | É o mesmo caminho de trocar de sessão: `releaseTerminal` e `hostTerminal` movem o elemento |
| Restauração por ordem de vista | Ao abrir o app, restaura primeiro a aba ativa da sessão aberta, depois a aba ativa das outras sessões, depois o resto. Hoje é uma de cada vez na ordem da lista |
| Gravação igual | `persist` mantém a espera de 120 ms e `writeStore` continua pulando texto idêntico |

Orçamentos propostos. O primeiro número é o resultado publicado da 0.7.3. Os outros são metas, a confirmar ou corrigir na primeira medição da tarefa ABA-12.

| Medida | Cenário | Orçamento |
| --- | --- | --- |
| CPU da página e da GPU, parado | 9 sessões de um terminal, agente parado em cada, janela na frente | Igual à 0.7.3, abaixo de 1% |
| CPU parado | 9 sessões de quatro terminais, 36 PTYs | Abaixo de 2% |
| Troca de aba | Sessão com quatro abas, 8000 linhas cada | Igual à troca de sessão medida hoje, com teto de 50 ms |
| Aba nova | Pasta local | Prompt no mesmo tempo de uma sessão nova hoje |
| Abertura do app | 36 terminais salvos | Primeira sessão pronta no mesmo tempo da 0.7.3 com 9 |
| Memória da página | 36 terminais parados | Medir e registrar. Acima do dobro da medida com 9, abre a tarefa de estacionar a aba fora da vista sem xterm, guardando só o histórico |
| Redesenho do card | Saída contínua numa aba fora da vista | No máximo dois por segundo, como hoje |

A medição usa a cópia isolada do app, com a conta real de agente parada, para não misturar o custo do agente com o do Cialai. Os testes de redesenho contam operações com N e com 10 vezes N terminais, e não tempo de relógio, para não oscilarem no CI.

### Segurança das abas

| Risco | Resposta |
| --- | --- |
| A página do celular é cliente não confiável | `session`, `order` e `title` são validados no Rust, não só na página |
| Título forjado por saída de programa | O título é texto limitado a 80 caracteres, sem controle nem marca de direção, e nunca decide estado, cor ou ícone |
| Enxertar terminal na sessão de outro | Agrupamento só entre terminais do mesmo aparelho. Terminal de Broto não entra em sessão local |
| Retomar o agente errado ao reabrir aba | `pty_resume_agent` já confere no Rust que a tag pertence àquele PTY, em `terminal.rs:1255`. A reabertura usa a mesma chamada |
| Histórico apagado por engano | `pty_prune` recebe todas as tags e só roda depois de uma leitura inteira do armazenamento, com teste |
| Biometria diluída por agrupar | Não se agrupa. A autorização continua por PTY |
| Fechamento por engano | Confirmação com processo rodando, pilha de reabertura, lápides contra evento atrasado |

### Testes e aceite

| Onde | O que entra |
| --- | --- |
| `packages/ui/scripts/check-terminal-sync.mjs` | Migração da versão 2 para a 3, adoção de terminal com e sem `session`, `pty_prune` com todas as tags, fechamento e reabertura |
| `check-session-card.mjs` | Card com um terminal idêntico ao atual; card com vários e a ordem de urgência |
| `check-phone-workbench.mjs` | Chips, pílulas, deslizar e segurar |
| `scripts/tests/` | Função pura de urgência, função pura de atalhos por sistema, contagem de redesenhos com N e 10 vezes N |
| Rust, `test:desktop` | Validação dos campos novos da apresentação, `session` no `pty_spawn`, `revealTerminal` pela tag da Barra de IA |
| `apps/mobile` | Retrato com e sem `terminals`, chave de aviso com a tag |
| `packages/i18n` | As mesmas chaves em português, inglês e espanhol; `check:text` sem parênteses nem travessões |

O aceite da frente está no documento 11. A ordem que protege a entrega é esta: primeiro o modelo, sem mudar a tela. A tarefa ABA-2 termina com toda sessão tendo exatamente um terminal e nenhuma diferença visível, e só é aceita com a suíte atual inteira passando. As telas novas vêm depois, em cima de um modelo já provado.

## Parte 2, som de aviso

Decisão 084. Tarefas ABA-10 e ABA-11.

### Quando toca

| Acontecimento | Som | Observação |
| --- | --- | --- |
| Turno do agente passa a espera | Aprovação | Três toques |
| Turno passa de ocupado a entregue | Entregue | Dois toques subindo |
| Trabalho comum terminado, de 4 s ou mais | Entregue | É o `finished` que a página já cria, em `runtime.js:1455` |
| Erro ou saída com código diferente de zero | Erro | Dois toques descendo |
| Sino do terminal e avisos por OSC | Nenhum | Ficam só no card. Programa barulhento não vira som na 0.8.0 |

O som nasce no mesmo ponto que hoje marca a atenção, `signalAttention`, em `runtime.js:1289`, e nas mudanças de turno. Não existe detector novo.

### O que é estar à vista

| Aparelho | Regra |
| --- | --- |
| Computador | A de `isViewed`, em `runtime.js:1285`: vista montada, visível, janela em foco e sessão selecionada. Soma-se uma condição: o terminal é a aba ativa |
| Celular | A mesma, mais uma: a tela aberta é a do terminal. Hoje voltar para a lista não limpa a sessão selecionada, e a última sessão aberta segue contando como vista. Isso é corrigido aqui, porque também afeta os avisos |

À vista não toca. Fora da vista toca.

### Regras contra barulho

| Regra | Valor |
| --- | --- |
| Restauração | Nada toca durante `replaying`, `restoring` e a abertura do app, como já vale para sino e avisos |
| Mesmo terminal | Não toca de novo em menos de 5 s |
| Rajada | Sons de terminais diferentes dentro de 1 s viram um só. Vence aprovação, depois erro, depois entregue |
| Único sinal | O som nunca é o único aviso. Card, chip e sino continuam mostrando o mesmo estado |

A decisão de tocar é uma função pura num módulo próprio, no molde de `cadence.js`: recebe o acontecimento, as preferências, o estado de vista, a hora e o último som, e devolve qual som tocar ou nenhum. É ela que os testes cobrem.

### Como o som é feito

| Ponto | Regra |
| --- | --- |
| Geração | Web Audio, três tons gerados, sem arquivo e sem rede. A política de conteúdo da página não muda |
| Custo parado | O contexto de áudio só é criado no primeiro som e é suspenso depois de 2 s de silêncio. Um contexto ligado sem tocar mantém o áudio do sistema acordado e pesaria na medida de CPU parado |
| Bloqueio de reprodução | Se o sistema exigir um gesto antes do primeiro som, o contexto é liberado na primeira tecla ou clique. Sem liberação, o som é pulado em silêncio, sem erro na tela |
| Volume | Preferência de 0 a 100, padrão 70, por cima do volume do sistema |

Falta provar a reprodução no WKWebView do macOS, no WebView2 e no WebKitGTK, com o Cialai em segundo plano.

### Preferências

| Aparelho | Onde fica | Padrão |
| --- | --- | --- |
| Computador | Bloco `alerts` em `preferences.json`, pelo `get_preferences` e `set_preferences`, com padrão em `desktop/preferences-model.js` e a seção Avisos em `Preferences.jsx` | Ligado |
| Celular, app na frente | Por aparelho, em `cialai_terminals_layout`, ao lado de `cardsCompact` | Desligado |
| Celular, app em segundo plano | Preferência da casca nativa, junto das de aviso | Desligado |

A seção Avisos tem o interruptor geral, um por estado, o volume e um botão para ouvir cada som. O celular nasce desligado porque no Android o som da página sai no volume de mídia, não no de toque.

### Aviso nativo no celular

Hoje o aviso nativo é mudo no iPhone: `notify.ts` pede a permissão com `allowSound` falso e marca `shouldPlaySound` como falso. No Android os canais `activity` e `attention` não definem som próprio. Ligar o som do aviso nativo é a tarefa ABA-11, separada, porque depende de prova em aparelho: no iPhone é preciso confirmar se a permissão de som pode ser acrescentada a quem já autorizou avisos sem som.

### Barra de IA

O documento 15 tem a regra Nenhum barulho para a Barra de IA, e ela continua valendo: a barra não toca nada. O som desta parte pertence aos terminais. O documento 15 ganha uma linha apontando para cá.

## Parte 3, QR como link

Decisão 083. Tarefas QRL-1 a QRL-7.

### Formato

| Uso | Texto do QR |
| --- | --- |
| Pareamento do celular | `https://cialai.com.br/p#` seguido do payload `CIALAI2.` de hoje |
| Pareamento de um Broto | `https://cialai.com.br/b#` seguido do payload `CIALAIQ1.` de hoje |

O domínio é só `cialai.com.br`. Qualquer outro host da distribuição responde com redirecionamento, e a Apple não aceita redirecionamento no arquivo de associação.

Tamanho medido com a biblioteca `qrcode` do próprio repositório: o payload de exemplo tem 750 caracteres e, com o prefixo, 774. Os dois dão QR na versão 22 com correção M. O link não aumenta o QR.

### Por que o payload não pode chegar a servidor nenhum

| Campo | O que revela |
| --- | --- |
| `s` | O segredo de uso único que autoriza o pareamento |
| `o` | O endereço onion do computador, que é permanente |
| `c` | Até seis endereços diretos, entre eles o IP da rede local e o IP público |
| `d` | Nome, id e chave pública do computador |

Tudo vai depois do `#`. O navegador não envia essa parte em requisição nenhuma, nem no cabeçalho de origem.

### Site

O site fica em outro repositório, `cialai-website`, publicado em S3 com CloudFront. Hoje toda página pública carrega o Google Analytics, inclusive a de erro 404.

| Peça | Regra |
| --- | --- |
| `p.html` e `b.html` | A função de entrada do CloudFront já serve `/p` a partir de `p.html`. Um arquivo só, com os três idiomas escolhidos pelo idioma do navegador, porque o caminho do link é único |
| Sem terceiros | Nenhum Google Analytics, nenhuma fonte, folha de estilo ou script de fora. Estilo e script dentro do arquivo |
| Política de conteúdo | Na própria página: nada por padrão, script só pelo hash do bloco, sem formulário e sem base. Referência de origem desligada. Página fora da indexação |
| Script | Lê o fragmento, tira o fragmento da barra de endereço na hora com `history.replaceState`, e nunca o grava na página, em link, em armazenamento ou em requisição |
| O que a página mostra | No iPhone, o botão da App Store. No Android, o do Google Play. No computador, a explicação de como parear. Sempre o aviso de que, depois de instalar, é preciso ler o QR de novo |
| `apple-app-site-association` | Em `/.well-known/`, sem extensão, como JSON, com o caminho `/p` e o caminho `/b` para o app `br.com.ordinum.cialai`. O identificador da equipe entra por referência às credenciais do documento 10 |
| `assetlinks.json` | Em `/.well-known/`, com o pacote `br.com.ordinum.cialai` e as impressões SHA-256 da chave de assinatura do Play e da chave de envio |
| Publicação | `scripts/deploy.sh` do site precisa de uma linha própria para o arquivo da Apple, com tipo JSON, porque ele não tem extensão. A função de entrada não reescreve o caminho, que contém ponto |
| Páginas de erro | `404.html` e `error.html` tiram da barra de endereço qualquer fragmento que comece com `CIALAI` antes de carregar o Google Analytics. Se `p.html` faltar um dia, o payload não vaza |
| Conferência depois de publicar | Os dois arquivos de associação respondem 200 como JSON e sem redirecionamento; `p.html` e `b.html` existem e não contêm `googletagmanager` |

A Apple distribui o arquivo de associação por uma rede própria, com cache. Ele precisa estar no ar dias antes da versão do app que o usa.

### App

| Peça | Regra |
| --- | --- |
| `app.config.ts` | `associatedDomains` com `applinks:cialai.com.br` no iOS. No Android, filtro de intent `https` com `autoVerify` para o host `cialai.com.br` e os caminhos `/p` e `/b`. O perfil de provisionamento do iOS ganha a capacidade de domínios associados |
| Entrada do link | Um módulo só, com `getInitialURL` e o evento `url` do `Linking`. Hoje o app não lê URL nenhuma, nem a do esquema `cialai` |
| Leitor do link | Função pura. Aceita só esquema `https`, host exato `cialai.com.br`, caminho `/p` ou `/b`, fragmento com o prefixo esperado, até 2048 caracteres do alfabeto base64url. Devolve o mesmo texto que o leitor de QR devolveria |
| Sem rede | O app nunca abre o endereço. Ele só tira o payload do texto |
| Depois do leitor | O caminho é o de hoje: `InspectPairPayload`, tela Vincular a este computador, pareamento com TLS preso à chave do computador |
| Leitor interno e Colar código | Aceitam o texto puro e o link |
| Broto | O caminho `/b` entrega o texto `CIALAIQ1.` à intenção `broto-qr`, a mesma do leitor |
| Esquema `cialai` | Continua sem leitura, pela decisão 012 |

Regras que não têm exceção:

* Um link nunca pareia sozinho. Ele sempre para na tela de confirmação, que mostra o nome do computador e avisa que o pedido veio de um link.
* Com o app bloqueado, a biometria vem antes da tela de confirmação.
* Um link que chega com um pareamento em andamento é ignorado.
* O sistema pode entregar o mesmo link duas vezes, na abertura e no evento. O segundo é descartado.

### Desktop

`PairingDialog.jsx` desenha o link desde a 0.8.0, na tarefa QRL-4, e abre nele por padrão, pela constante `PAIR_QR_DEFAULT` de `tunnel-model.js`. O motivo é a prova do dono do produto com o iPhone em 20/12/2026: diante do QR de texto, a câmera do sistema oferece buscar `CIALAI2.…` no Google, e um toque manda o payload inteiro, com o segredo, o endereço onion e os IPs, para a busca. No link o payload fica no fragmento, que nunca vai ao servidor, e a página `/p` não carrega terceiros.

O leitor do app 0.7 ou mais antigo recusa qualquer texto que não comece com `CIALAI2.`. Para ele o diálogo oferece Meu app não reconhece este QR, que mostra o QR no formato antigo, com a instrução de ler pelo leitor do app e não pela câmera do sistema. A escolha vale só enquanto o diálogo está aberto: reabrir volta ao link. O código para copiar continua no formato puro, que é mais curto.

O QR em link é desenhado com 320 px e o de texto com os 280 px de sempre. Com o payload no teto, 700 bytes de JSON, os dois dão versão 25 com correção M: 2,6 px por módulo no link e 2,3 px no texto. A prova com a câmera decide se o QR precisa crescer mais.

A janela do Broto segue o mesmo molde desde 20/12/2026, na tarefa QRL-5: abre no link `https://cialai.com.br/b#` seguido do payload `CIALAIQ1.`, explica a câmera e o app 0.8.0, oferece Meu app não reconhece este QR e volta ao link quando a tela é aberta de novo. O lado fica em 280 px nos dois formatos, porque a janela encolhe até 360 px. O código está em `packages/ui/src/broto/qr-mode.js` e a distribuição sai com a próxima release do Broto.

### Desenho da marca

Os dois QR, do pareamento e do Broto, saem de `packages/ui/src/components/brand-qr.js`, que pega a matriz da biblioteca `qrcode` e desenha por conta própria. Módulos de dado em `#241321` sobre branco, quadrados, com um brilho escuro num canto que não toca o centro que o leitor amostra. Olhos com o anel escuro e o miolo em `#d70087`. No centro, o mascote do instalador numa placa branca com cantos em degrau, alinhada à grade: cada pixel do mascote é meio módulo, ou um quarto de módulo em QR pequeno, o que deixa o mascote com perto de 30 por 45 px na tela em qualquer tamanho.

A regra de leitura manda no desenho. O símbolo é o mesmo QR de antes, correção M na menor versão: subir a correção aumentava a versão, e a prova mostrou o zbar sem ler com perspectiva da versão 13 em diante, com ou sem mascote. A placa apaga módulos de dado, então ela só entra quando as palavras tocadas por ela gastam no máximo metade do que o pior bloco corrige sem saber onde está o erro; nos payloads reais isso fica entre 0,2 e 0,4. Abaixo de 200 caracteres o QR pode sair sem mascote. A zona de silêncio continua de dois módulos e o canvas usa `image-rendering: pixelated`. O desenho e o mapa do mascote só carregam com o QR, por import dinâmico.

O leitor do autoteste, `tools/selftest/qr.js`, corrige erros pelo Reed-Solomon de cada bloco e lê o QR da marca de volta do canvas; `tools/check/selftest.mjs` desenha o QR da marca dos dois formatos, do pareamento e do Broto, em toda versão até a 25, e exige o texto exato, a versão de antes e a correção de fato usada. A prova de 20/12/2026 leu as capturas dos dois diálogos com zbarimg, com o Vision da Apple e com o zxing-cpp, na original e reduzida a 60%, sem nenhuma falha.

### Ameaças

| Ameaça | Resposta | O que sobra |
| --- | --- | --- |
| Outro app registra o mesmo link | Link verificado só abre o app dono do domínio. No iPhone e no Android 12 em diante isso é do sistema | No Android 8 a 11, que o app ainda aceita, o sistema pode mostrar uma lista de apps. O segredo é de uso único e só um aparelho vence o pareamento |
| Link de pareamento enviado por mensagem para enganar | Tela de confirmação obrigatória, com o nome do computador e a origem do pedido | A pessoa ainda pode confirmar. O texto da tela precisa dizer para continuar só diante da tela do computador |
| Site alterado por um invasor | Página estática, sem terceiros, com política de conteúdo. Quem tem o app nunca carrega a página | Para quem ainda não tem o app, o site passa a fazer parte da base de confiança. Antes desta decisão, nenhum servidor fazia |
| Payload no histórico do navegador | O fragmento é tirado da barra na hora. O código gira a cada 90 s e expira em 600 s. A aprovação por código no computador nasce ligada | Tirar da barra não tira do histórico: a revisão de 20/12/2026 achou o endereço completo no histórico e nos arquivos de sessão do Chromium, e na Performance API do Chromium e do WebKit. O segredo expira em dez minutos, mas o endereço onion, os IPs, o nome e a chave pública do computador ficam no navegador de quem abriu a página sem o app, e seguem para a conta dele se a sincronização de histórico estiver ligada. Quem tem o app não passa pelo navegador |
| Leitor de QR de terceiros que envia o endereço lido para o próprio servidor | Fora do alcance do Cialai. Vale o uso único, o prazo e a aprovação por código no computador | Um leitor assim vê o payload. A câmera do sistema não faz isso |
| Câmera do sistema diante do QR de texto | O diálogo abre no link desde a 0.8.0. No modo texto, a instrução manda ler pelo leitor do app e não pela câmera do sistema | Quem volta ao QR de texto para o app antigo e aponta a câmera do iPhone ainda recebe a oferta de buscar o código no Google, e um toque manda o payload para a busca |
| Página de erro com Google Analytics | Remoção do fragmento antes do script, e conferência de que `p.html` existe a cada publicação | Nenhum, se a conferência rodar |

O `SECURITY.md` e os documentos 05, 06 e 07 passam a descrever essa superfície, na tarefa QRL-7.

### Testes e aceite

| Onde | O que entra |
| --- | --- |
| `apps/mobile` | Tabela de aceitar e recusar do leitor do link: host parecido, caminho errado, esquema `http`, fragmento vazio, prefixo trocado, texto longo demais, caractere fora do alfabeto |
| `packages/tunnel-core` | Nada muda no codec. Os testes atuais continuam valendo |
| Site | Conferência depois de publicar, e captura de rede abrindo `/p` com um payload de teste: nenhuma requisição leva o fragmento |
| Aparelhos, QRL-6 | Câmera do iPhone com e sem o app; câmera e Lens do Android com e sem o app; Android 11 com a lista de apps; leitor interno com QR antigo e novo; Colar código; app antigo diante do QR novo |
| Associação | Validação do arquivo da Apple e `pm get-app-links` no Android mostrando o domínio verificado |

## Ordem de execução

| Passo | Tarefas | Pode andar junto |
| --- | --- | --- |
| 1 | ABA-12, primeira medição da 0.7.3 com 9 e com 36 terminais, para ter o número de partida | QRL-1, site |
| 2 | ABA-1 e ABA-2, modelo e migração sem mudar a tela | ABA-10, som no computador |
| 3 | ABA-3, Rust | QRL-2, app |
| 4 | ABA-4, ABA-5 e ABA-6, abas, card e atalhos | |
| 5 | ABA-7, ABA-8 e ABA-9, celular e Broto | ABA-11, som do aviso nativo |
| 6 | ABA-12, segunda medição, comparada com a primeira | QRL-3, app nas lojas |
| 7 | Release 0.8.0 com as abas e o som | |
| 8 | QRL-4 a QRL-7. A QRL-4 saiu na própria 0.8.0, com o link como padrão | |

O QR em link no desktop saiu na 0.8.0 como padrão, pela atualização de 20/12/2026 da decisão 083. O app 0.7 ou mais antigo lê o QR de texto pela opção do diálogo.

## Pontos em aberto

Cada um tem uma recomendação. Nenhum bloqueia o passo 1.

| Ponto | Recomendação | Alternativa |
| --- | --- | --- |
| Atalho direto para sessão nova | Não criar agora. ⌘T abre o menu, e Nova sessão está nele com uma letra | Dar ⌘N à sessão nova e mover Novo arquivo temporário, o que muda um atalho que já existe |
| Aprovação por código no pareamento | Decidido em 20/12/2026: nasce ligada, com migração única para quem nunca escolheu. Afeta só o pareamento do celular, não o do Broto | |
| Som no celular | Nascer desligado | Nascer ligado como no computador |
| Terminais de um Broto num card só | Deixar para depois da 0.8.0 | Entrar em ABA-9 |
| Sino do terminal com som | Não entrar na 0.8.0 | Uma quarta opção em Avisos, desligada por padrão |

## Documentos a atualizar na entrega

| Documento | O que muda | Tarefa |
| --- | --- | --- |
| 01 | A frase da sessão: uma pasta com um ou mais terminais | ABA-1 |
| 04 | Tabela de atalhos, card com chips, faixa de abas | ABA-6 |
| 05 | Abas na página do celular, retrato com `terminals`, entrada por link | ABA-8 e QRL-2 |
| 06 | Formato do QR em link e a tabela de ameaças | QRL-7 |
| 07 | Campos novos da apresentação, `session` no `pty_spawn`, e a concessão de vista de 45 s, que o documento ainda diz ser de 15 s | ABA-3 |
| 15 | Linha apontando para o som dos terminais | ABA-10 |
| `SECURITY.md` | Link verificado, site na base de confiança para quem não tem o app | QRL-7 |
| `docs/releases/0.8.0.md` | Página da versão | Release |
