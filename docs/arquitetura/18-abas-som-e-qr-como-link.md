# Abas na sessão, som de aviso e QR como link

Este documento é a especificação de execução das decisões 082, 083 e 084 para a próxima versão depois da 0.7.3, prevista como 0.8.0. Ele diz o que construir, onde mexer, em que ordem, o que medir e o que não pode piorar. O estado da implementação está na tabela abaixo. As decisões estão no documento 12 e as tarefas nas frentes ABA e QRL do documento 11. O protótipo navegável aprovado em 20/12/2026 fica em `_INTERNO_ORDINUM/prototipos/abas-na-sessao`, fora do Git, e é a referência visual.

Os números de linha citados foram conferidos no código da 0.7.3 em 20/12/2026. Eles servem para achar o lugar e envelhecem; o nome da função vale mais que o número.

## Estado em 21/12/2026

| Item | Estado | Limite atual |
| --- | --- | --- |
| Abas na sessão | Implementado na 0.8.0 | Homologado no macOS, no Windows e no Linux. No celular, a tela da sessão vem do computador; a casca nativa mostra a contagem de abas e abre a aba certa pelo aviso |
| Som de aviso | Implementado na 0.8.0 | Provado no macOS por gravação da saída do app. O som do aviso nativo com o celular em segundo plano segue sem prova em aparelho. No AppImage do Linux, a 0.8.0 fecha ao tocar um som no Arch e no Ubuntu 24.04 ou mais novo, pelo relato do PR 5. A correção é a ABA-16 |
| QR como link | Site, app e desktop implementados; link como padrão desde a 0.8.0 | O diálogo abre no QR em link, porque a câmera do iPhone, diante do QR de texto, oferece buscar o código inteiro no Google. Meu app não reconhece este QR volta ao QR de texto para o app 0.7 ou mais antigo. O QR do Broto abre no link `/b` no código, QRL-5, com a mesma saída, e chega às pessoas com a próxima release do Broto. Os dois QR têm o desenho da marca, com o mascote no centro. A leitura do link pela câmera de um aparelho físico segue sem prova |
| Faixa de abas sempre visível | Implementado na 0.8.1 | Homologado no macOS, no Linux e no Windows, abrindo sobre os dados da 0.8.0. Tarefa ABA-13 |
| Estado do chip pela forma | Implementado na 0.8.1 | Arco na borda, exclamação, check e x, na cor da sessão. Exclamação e check vistos no app no macOS, no Linux e no Windows; o arco foi conferido no navegador. Tarefa ABA-17 |
| Lido de verdade | Implementado na 0.8.1 | Provado no teste do runtime com relógio falso: visto aos 179 s, fora da vista aos 181 s, de volta com um clique. No app, o sino de abas fora da vista tocou no macOS e no Linux, e o da aba à vista não. Tarefa ABA-18 |
| Paleta por urgência | Implementado para a 0.8.1, sem release | Coberto por teste da ordem. Tarefa ABA-19 |
| Computador acordado com agente trabalhando | Implementado na 0.8.1, ligado por padrão | Testes do Rust, com a liberação real depois de 30 s. No macOS, o `pmset` mostrou o repouso seguro pelo app com o agente trabalhando e solto depois da entrega. Falta a mesma prova no Windows e no Linux. Tarefa ABA-20 |
| Preferências em abas | Implementado na 0.8.1 | Conferido no navegador nas seis abas, em janela larga e estreita, com o teclado, e no app do Windows. Tarefa ABA-21 |
| CPU do card em relação à máquina | Implementado na 0.8.1 | Testes do formato e do card, e teste do Rust com o número de núcleos. No Windows o card mostra o CPU de 0 a 100%. Falta comparar com o monitor do sistema. Tarefa COR-5 |
| AppImage com os plugins de áudio | Integrado na 0.8.1 pelo PR 5 | O `appimage-smoke.yml` abriu o AppImage no Ubuntu 24.04 e no Arch com o WebKit usando os plugins do bundle. O contêiner do Arch ganhou a `alsa-lib`, que todo Arch com som tem. Tarefa ABA-16 |
| Mais acontecimentos com som | Implementado na 0.8.1, desligados por padrão | Testes da decisão e do runtime, com a espera do sino e a queda de 5 s. Ouvidos pela gravação da saída do app: começou a trabalhar e sino no macOS, sino no Linux. No Windows o sino foi detectado e marcado, mas o som não foi ouvido. Tarefa ABA-14 |
| Som próprio por acontecimento | Implementado na 0.8.1 | Conversão provada no Rust com WAV, MP3, FLAC, Ogg Vorbis e AIFF; toque, corte e volta ao som do Cialai provados com áudio falso. O arquivo próprio do sino tocou no macOS e no Linux pela gravação da saída, e aparece na aba Avisos do Windows. O diálogo de escolher arquivo não foi usado. Tarefa ABA-15 |
| Uso da IA na aba | Implementado na 0.8.1 | Conferido na demonstração no navegador: 41% e 3% nas abas com agente, nada na aba de terminal. Tarefa ABA-22 |
| Trabalho em segundo plano como trabalhando | Implementado para a 0.9.0, sem release | Testes do Rust e prova em 27/12/2026 no macOS com os agentes de verdade, pelo teste manual `watch_a_real_agent_turn`: um `sleep` em segundo plano segurou trabalhando até terminar no Claude Code e no Codex, e um servidor foi descartado em 14 s. A amostra custou 1,2 ms. No app do macOS, em 28/12/2026, com um agente de teste que grava o mesmo registro do Claude Code, o turno fechou, o card seguiu em Processando por mais 30 s e só então mostrou Resposta entregue, com um único som de entregue na mesma hora e a vigília liberada depois. No app do Windows 11 e do Linux, no mesmo dia e com o mesmo tipo de agente, o card seguiu em Processando até o comando acabar, e no Linux um servidor deixou de contar em menos de 30 s. Decisão 086, tarefa ABA-23 |
| Botão de mudo na barra do topo | Implementado para a 0.9.0, sem release | Testes do botão, do motor de som e cenário de navegador nos três sistemas, com Preferências abertas. No app do Windows, em 28/12/2026, o clique trocou o ícone e gravou `alerts.sound` nos dois sentidos, e o mesmo nos apps do macOS e do Linux. Tarefa ABA-24 |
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
| 3 | Trabalhando | Turno do agente ocupado e, a partir da 0.9.0, trabalho do agente em segundo plano com o turno fechado |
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
| Card com vários | Linha de estado do terminal mais urgente, o nome dele embaixo, e a fileira de chips. CPU e memória somam os terminais. Na 0.8.1 o CPU passa a ser mostrado em relação à máquina inteira, pela COR-5 |
| Faixa de abas | Dentro do quadro do terminal, em `WorkArea.jsx`. Na 0.8.0 só aparece com mais de um terminal ou quando a pessoa pede uma aba. Na 0.8.1 passa a aparecer sempre na sessão local, pela ABA-13 |
| Título da aba | Nome dado pela pessoa, ou título escrito pelo agente, ou primeira mensagem, ou nome do agente, nessa ordem. Sempre como texto, nunca como HTML |
| Explorador, editor, navegador e grafo | Continuam da sessão. O explorador segue o `shellCwd` do terminal ativo |
| Busca na saída | Usa o `search` do terminal ativo |
| Soltar arquivo no card | Entrega ao terminal ativo |
| Fechar aba | Pede confirmação com processo em primeiro plano, como `requestCloseSession` faz hoje. A última aba fecha a sessão |
| Reabrir aba | Pilha de até 10 abas fechadas, só na memória. A aba fechada mata o PTY mas mantém histórico e retomada até sair da pilha ou o app fechar |
| Evento atrasado | Um evento de PTY que chega depois do fechamento não ressuscita a aba. A tag fechada fica numa lista de lápides até o PTY sumir da lista do Rust |
| Pasta já aberta | Pedir sessão nova numa pasta que já tem sessão oferece abrir como aba dela |

### Faixa sempre visível, na 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. A decisão está na atualização de 21/12/2026 da decisão 082 e a tarefa é a ABA-13.

| Peça | Regra |
| --- | --- |
| Onde muda | `showTabStrip`, em `terminal-tabs.js`, passa a devolver verdadeiro para toda sessão local. `WorkArea.jsx` já desenha a faixa a partir dela |
| Aba única | Mesmo ícone, título e estado das outras. O botão de fechar fecha a sessão, com a confirmação de hoje |
| Botão de mais | Sempre ao lado da última aba, abrindo o mesmo menu do ⌘T |
| Broto | Sessão de um Broto segue sem faixa, porque tem um terminal só e não abre aba |
| Card e celular | Não mudam. O card com um terminal sai igual, e as pílulas do celular seguem a partir da segunda aba |
| Altura do terminal | Todo terminal de sessão com uma aba fica uma faixa mais baixo. Cada um recebe no máximo um redimensionamento, na primeira vez que aparece depois da atualização, e nenhum ao trocar de sessão |
| Histórico restaurado | A sessão restaurada abre no fim do histórico com a faixa presente desde o primeiro quadro, para a faixa não entrar depois e empurrar a vista |
| Pendências da 0.8.0 no caminho | No Linux, voltar a uma sessão pelo card já manda dois redimensionamentos ao shell, e a segunda restauração de um histórico curto abre com a tela quase vazia. As tarefas COR-3 e COR-2 do roadmap corrigem as duas antes, para a contagem e a regra do histórico valerem nos três sistemas |
| Testes | `terminal-tabs.test.cjs` e os cenários de navegador que esperam sessão sem faixa mudam junto. Um cenário novo conta os redimensionamentos de uma sessão de um terminal ao atualizar e ao trocar de sessão |

### Estado do chip pela forma, na 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. Pedido do dono do produto em 21/12/2026, registrado na atualização da mesma data da decisão 082. A tarefa é a ABA-17. A cor é sempre a da sessão, e o estado passa a aparecer pela forma, pelo lugar e pelo movimento. As marcas abaixo foram escolhidas pelo dono do produto em 21/12/2026, sobre o protótipo em `_INTERNO_ORDINUM/prototipos/chips-estado`.

| Estado | Na 0.8.0 | Na 0.8.1 |
| --- | --- | --- |
| Trabalhando | Bolinha na cor da sessão que cresce 6%, o que em 9 px não se vê | Sem bolinha. Um arco na cor da sessão corre pela borda do chip |
| Pedindo ação | Bolinha laranja piscando | Uma exclamação parada no canto, na cor da sessão |
| Entregou | Bolinha verde parada | Um check parado, na cor da sessão |
| Erro | Bolinha vermelha parada | Um x parado, na cor da sessão |
| Parado | Só o ícone | Só o ícone |

| Ponto | Regra |
| --- | --- |
| Cor | Sempre a da sessão. Nenhum estado troca a cor |
| Motivo | Numa sessão verde, o trabalhando de hoje fica igual ao verde do entregou, e a pessoa não sabe qual aba trabalha, qual pede ação e qual tocou o som |
| Sino e aviso do programa | Hoje viram bolinha laranja pulsando, por `attentionMark`. Passam a usar a marca de pedindo ação |
| Onde muda | `STATE_MARKS`, em `terminal-tabs.js`, `StateBadge`, em `TerminalChips.jsx`, e `terminal-chips.css`. A mesma leitura de estado serve aos chips do card, às abas da faixa e às pílulas da página do celular, e os três mudam juntos |
| Casca nativa do celular | Não muda nesta versão |
| Movimento reduzido | Com `prefers-reduced-motion` ou `data-motion="none"`, o arco para de correr e vira um contorno parado na borda do chip. As outras marcas já são paradas, então os estados seguem diferentes sem movimento |
| Custo | Animação só em CSS, sem JavaScript por quadro. Entra na comparação de desempenho com agentes trabalhando, com a janela na frente e atrás, dentro do teto |
| Testes | `terminal-tabs.test.cjs` cobre a marca de cada estado. Um cenário de navegador confere os cinco estados numa sessão verde e numa vermelha, e o modo de movimento reduzido |

### CPU e memória do card, correção prevista para a 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. Pedido do dono do produto em 21/12/2026, depois de ver um card com CPU 449%. A tarefa é a COR-5. A conta está certa; o defeito é de leitura.

| Ponto | Como é na 0.8.0 |
| --- | --- |
| CPU | O Rust mede cada árvore de processos como porcentagem de um núcleo, e o card soma as abas, em `summedMetrics`. Num Mac de 10 núcleos o teto é 1000%, e 449% são 4,5 núcleos ocupados |
| Memória | Soma da árvore de processos de cada aba: a coluna Memória do Monitor de Atividade no macOS, PSS no Linux e conjunto de trabalho privado no Windows. Nenhuma das três conta duas vezes a memória compartilhada |
| O que falta | O card não diz de qual aba vem o peso, e a página não conhece o número de núcleos do computador |

| Ponto | Regra da 0.8.1 |
| --- | --- |
| Escala do CPU | O card mostra o CPU em relação à máquina inteira, de 0 a 100%. É o valor de hoje dividido pelo número de núcleos lógicos. Os 449% viram 45% |
| Número de núcleos | Vem do Rust, junto das métricas. A página do celular usa os núcleos do computador, nunca os do celular |
| Broto | A conferir na tarefa se o Broto manda métricas. Se mandar, vale o número de núcleos da máquina dele |
| Sem o número de núcleos | O card mostra o valor em núcleos, como 4,5 núcleos, e nunca uma porcentagem acima de 100 |
| Valor por núcleo | Continua por baixo, sem mudar. É por ele que `CPU_FLOOR_PERCENT`, em `activity-state.js`, decide se o terminal está ocupado. Só a exibição muda, em `fmtCpu` |
| Processo preso em um núcleo | Num computador de 10 núcleos ele aparece como 10%. A dica do card mostra também o valor em núcleos, para esse caso não sumir |
| Memória | A conta não muda. A dica do card lista cada aba com o CPU e a memória dela, para se ver qual terminal pesa. O total continua no card |
| Redesenho | O card segue redesenhando só quando o texto muda, por `shown-metrics.js` |
| Testes | Os testes de `fmtCpu` e do card cobrem 10 núcleos, um núcleo e a falta do número. Um teste do Rust confere o número de núcleos nas métricas |
| Prova | Uma sessão com quatro agentes comparada com o Monitor de Atividade no macOS, com o Gerenciador de Tarefas no Windows e com o `ps` no Linux. Hoje a memória é leitura do código, sem essa medição |

### Paleta por urgência, na 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. Atualização de 21/12/2026 da decisão 082, tarefa ABA-19.

| Ponto | Regra |
| --- | --- |
| Hoje | Com a busca vazia, a paleta do ⌘K lista as sessões na ordem em que o estúdio as entrega, por `registerPaletteProvider`, em `Workbench.jsx` |
| Na 0.8.1 | Com a busca vazia, as sessões vêm na ordem de urgência de `URGENCY_STATES`, em `urgency.js`, a mesma dos chips e do card. Cada sessão vale pelo terminal mais urgente dela |
| Empate | Sessões no mesmo estado seguem na ordem de hoje |
| Ordem congelada | A lista é montada ao abrir a paleta e não se mexe enquanto ela está aberta, como já acontece em `CommandPalette.jsx` |
| Com texto na busca | Nada muda. Vale a pontuação de hoje |
| Comandos | A posição das sessões em relação aos comandos não muda |
| Testes | Um teste da ordem com sessões nos seis estados, e outro que muda o estado de uma sessão com a paleta aberta e confere que a lista não se mexe |

### Uso da IA na aba, na 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. Pedido do dono do produto no mesmo dia, olhando a faixa de abas com três agentes. A tarefa é a ABA-22.

| Ponto | Regra |
| --- | --- |
| O que mostra | O percentual usado da janela principal do plano da conta do agente que roda na aba, o mesmo número do card, por `sessionPlan` |
| Onde | Depois do título da aba, em texto pequeno na cor secundária. Leitura velha fica apagada |
| Quando some | Aba sem agente, aba encerrada, conta sem leitura e aba em renomeação |
| Leitor de tela e dica | O nome da aba ganha o uso, como 41% do plano usado |
| Redesenho | O inteiro arredondado entra na chave da aba: ela redesenha quando o número muda, não a cada leitura do Rust |
| Fonte | Nenhuma leitura nova. É o uso que o card já busca por `ai_usage` e pelas contas |
| Celular | Fica igual nesta versão |
| Testes | `tabUsage`, em `terminal-tabs.js`, coberto em `terminal-tabs.test.cjs`, e a demonstração no navegador |

### Trabalho em segundo plano

Decisão 086, tarefa ABA-23, na 0.9.0. O código mora em `workspace/background.rs`, com a leitura de cada agente em `workspace/agent_state.rs` e o encaixe na amostra do card em `workspace/terminal.rs`.

O comportamento abaixo foi medido em 27/12/2026 com o Claude Code 2.1.358 e o Codex 0.174, e corrige o que esta seção supunha antes.

| Ponto | O que os agentes fazem |
| --- | --- |
| Claude Code com um comando em segundo plano | Fecha o turno e grava `shell` no estado da sessão. Versões anteriores gravavam `idle`. Quando o comando termina, o próprio Claude acorda e volta a `busy` antes de fechar em `idle` |
| Claude Code com um subagente em segundo plano | Continua em `busy` até o subagente terminar, então não precisa de regra própria |
| Processos do Claude Code | O comando é filho direto, no próprio grupo de processos, e traz `shell-snapshots` nos argumentos. Os servidores MCP e o `caffeinate`, que sobrevive até 5 minutos, também são filhos e não trazem essa marca |
| Codex | Os comandos rodam no `codex app-server`, um serviço compartilhado fora da árvore do terminal. O registro da conversa diz qual comando ficou rodando e quando terminou |

| Ponto | Regra |
| --- | --- |
| O que muda | Terminal de agente com trabalho em segundo plano vivo fica em trabalhando, com o arco na borda do chip |
| O que conta no Claude Code | O comando marcado com `shell-snapshots`, com a árvore dele. Contar todo filho novo, como esta seção previa, prenderia o estado por causa do `caffeinate` e de servidor MCP que nasce tarde |
| O que conta no Codex | O comando aberto no registro da conversa. A conversa é ligada ao terminal só pela pasta e pela coincidência do começo e do fim do turno, com folga de 3 s, e só quando uma única conversa serve. Na dúvida, não conta. A ligação serve para ler o estado, nunca para retomar |
| Trabalho comum parado | Deixa de contar depois de 10 minutos abaixo de 1% de CPU e sem saída |
| Servidor parado | Processo com porta TCP aberta deixa de contar depois de 15 s abaixo de 10% de CPU e sem saída. Servidor que já estava quieto quando o turno fechou não segura nada |
| Depois de descartado | Fica descartado até o próximo turno. Voltar a contar a cada pico de um servidor tocaria o som de entregue várias vezes para o mesmo turno |
| Ordem de urgência | Pede aprovação e erro seguem acima. O segundo plano ocupa o lugar de trabalhando |
| Entregou | Só quando o turno fechou e não resta nada em segundo plano. O check, o som de entregue e a marca de não visto esperam o fim do segundo plano |
| Começou a trabalhar | O som não toca de novo quando o turno fecha e o segundo plano continua, porque o estado não saiu de trabalhando |
| Vigília | O segundo plano vivo segura o computador acordado por até 4 horas depois de o turno fechar. O teto de 30 minutos sem saída, da decisão 085, soltaria a máquina no meio de uma transcrição longa, que não escreve no terminal |
| Barra de IA | Usa o mesmo veredito do card. Para agente aberto fora do Cialai, vale o limite de 10 minutos depois de o turno fechar |
| Celular | O retrato manda trabalhando, então a página e a casca nativa mostram o arco sem release nas lojas |
| Broto | Só terminais locais na 0.9.0. O Broto mede os próprios processos e entra depois, pela mesma regra |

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
| Sino do terminal e avisos por OSC | Nenhum | Ficam só no card. Programa barulhento não vira som na 0.8.0. Na 0.8.1 ganham som opcional, desligado por padrão, pela ABA-14 |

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

### Botão de mudo

Tarefa ABA-24, pedida pelo dono do produto em 21/12/2026, na 0.9.0. O botão mora em `packages/ui/src/desktop/AlertMuteButton.jsx`, e a gravação passa pelo comando `alert_sound_enabled`, que muda só o interruptor.

| Ponto | Regra |
| --- | --- |
| Lugar | Barra do topo, em `packages/ui/src/desktop/Toolbar.jsx`, ao lado do botão de tema e antes da engrenagem, com a mesma classe `mac-tool` e o mesmo tamanho de ícone |
| Ícone | Alto-falante com ondas quando há som, alto-falante cortado no mudo, os dois da biblioteca de ícones que a barra já usa |
| O que muda | O interruptor Som de Preferências › Avisos, `alerts.sound`. Não há preferência nova, e os dois controles mostram sempre o mesmo valor |
| O que fica | A escolha de cada aviso, o volume e os arquivos próprios. Religar o som volta exatamente ao que estava |
| Som tocando | Silenciar corta na hora um som que esteja tocando, inclusive um arquivo próprio longo |
| Sinal visual | Chips, card e sino seguem mostrando o estado no mudo, porque o som nunca é o único aviso |
| Duração | O mudo vale até alguém religar, também depois de fechar e abrir o app |
| Texto | Dica e nome para o leitor de tela: Silenciar avisos e Ligar o som dos avisos, nos três idiomas, com `aria-pressed` |
| Alcance | Só os sons do computador. A página do celular tem o próprio interruptor, e a Barra de IA segue muda |
| Preferências abertas | A troca pelo botão entra no rascunho e no que conta como salvo, sem mexer no resto do rascunho. Fechar sem salvar não a desfaz |
| Testes | Teste do componente: o clique muda `alerts.sound` e mantém o resto de `alerts`; teste da decisão de tocar com `sound` desligado; cenário de navegador com o botão e Preferências abertas |

### Aviso nativo no celular

Hoje o aviso nativo é mudo no iPhone: `notify.ts` pede a permissão com `allowSound` falso e marca `shouldPlaySound` como falso. No Android os canais `activity` e `attention` não definem som próprio. Ligar o som do aviso nativo é a tarefa ABA-11, separada, porque depende de prova em aparelho: no iPhone é preciso confirmar se a permissão de som pode ser acrescentada a quem já autorizou avisos sem som.

### Barra de IA

O documento 15 tem a regra Nenhum barulho para a Barra de IA, e ela continua valendo: a barra não toca nada. O som desta parte pertence aos terminais. O documento 15 ganha uma linha apontando para cá.

### AppImage do Linux que fecha ao tocar som, correção prevista para a 0.8.1

Ainda não integrado. É o PR 5, de Jorge Francisco da Silva, aberto em 21/12/2026, e a tarefa é a ABA-16. Os fatos abaixo vêm do PR e não foram reproduzidos nesta máquina.

| Ponto | O que o PR diz |
| --- | --- |
| Defeito da 0.8.0 | O AppImage fecha sozinho quando toca um som. O caso comum é o aviso de um terminal fora da vista; um áudio aberto no editor cai do mesmo jeito. Foram três quedas num dia, num Arch Linux, com o app em segundo plano |
| Sinal no log | `GStreamer element autoaudiosink not found`, seguido do `WebKitWebProcess` encerrado com SIGABRT |
| Causa | O AppImage traz o GStreamer 1.20 do Ubuntu 22.04 sem plugin nenhum. Ele procura plugins numa pasta que não existe no Arch e que, no Ubuntu 24.04 ou mais novo, só tem plugins de um GStreamer mais novo, que ele recusa. No Ubuntu 22.04 funciona por coincidência |
| Contorno na 0.8.0 | Desligar o som em Avisos. Não cobre o áudio aberto no editor |
| Correção | O AppImage leva 14 plugins de áudio, listados em `tools/release/gstreamer-plugins.mjs`, e o AppRun aponta o GStreamer só para eles. Os terminais não herdam essas variáveis |
| Custo | Cerca de 2 MB a mais no AppImage |
| Provado pelo autor | No WebKit do bundle corrigido, num Arch Linux, um WAV por `new Audio` com `blob:` e um `AudioContext` tocam sem queda |
| Pendente | `appimage-smoke.yml` em Ubuntu 24.04 e Arch, `ci.yml`, e o app completo aberto com este AppImage |

O que a correção muda no resto da 0.8.1:

| Ponto | Consequência |
| --- | --- |
| Ordem | A ABA-16 entra antes da ABA-14 e da ABA-15. Sem ela, cada acontecimento novo com som é mais uma ocasião de queda no AppImage |
| Só WAV no AppImage | Dos 14 plugins, o único que lê formato de arquivo é o `wavparse`. O webview do AppImage não decodifica MP3, Ogg nem FLAC. Por isso a conversão da ABA-15 é feita no Rust, e não na página |
| Lista de plugins | A ABA-15 não acrescenta plugin. O som próprio chega ao webview já em WAV |
| deb e rpm | Usam o GStreamer do sistema e ficam fora do PR. Falta conferir se um sistema sem o `autoaudiosink` instalado derruba o app do mesmo jeito |
| Homologação | O Linux passa a ser homologado tocando um som no AppImage, em Arch e em Ubuntu 24.04 ou mais novo, com o app em segundo plano |

### Preferências em abas, na 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. Pedido do dono do produto em 21/12/2026, tarefa ABA-21. Hoje `Preferences.jsx` abre um `AppModal` de largura média com onze seções numa rolagem só. Com a ABA-14 e a ABA-15, a seção Avisos passa de cinco para mais de quinze linhas, e a folha única deixa de caber.

| Ponto | Regra |
| --- | --- |
| Tamanho | Um modal maior, com largura e altura fixas enquanto a janela permite, para a folha não mudar de tamanho ao trocar de aba. Em janela pequena ele ocupa o espaço que houver, com margem |
| Navegação | Uma coluna de abas à esquerda, como nos Ajustes do sistema. Em janela estreita a coluna vira uma fileira no topo, com rolagem lateral |
| Rolagem | Cada aba rola por dentro. O título, as abas e o rodapé ficam parados |
| Rascunho | Continua um só. Trocar de aba não perde o que foi mexido, e Cancelar e Salvar alterações valem para tudo |
| Abertura | Abre na primeira aba. Os atalhos que hoje levam a uma seção, por `prefs-alerts`, `prefs-notch` e `prefs-agents`, abrem na aba certa |
| Teclado | As abas são um `tablist` de verdade: setas trocam de aba, e o foco entra no conteúdo com Tab |
| O que não muda | Nenhuma opção muda de nome, de valor nem de lugar no `preferences.json`. É só reorganização da tela |
| Idiomas | Os nomes das abas entram nos três idiomas, e o `check:text` confere |

| Aba | O que reúne |
| --- | --- |
| Geral | Tema da janela, tema do terminal, idioma, material da janela no Windows e atualizações |
| Terminal | Shell, argumentos, idioma do shell, prefixos do PATH, cards compactos, comando `cialai` e pastas de projeto |
| Avisos | Som, volume, os acontecimentos e, com a ABA-15, o som de cada um |
| Agentes | Perfis de agentes, gancho do Claude Code e Barra de IA |
| Rede e energia | Nome do computador, confirmação do celular, vigília com celular conectado e, com a ABA-20, vigília com agente trabalhando |
| Avançado | Dev Browser e arquivos do app |

| Onde | O que entra |
| --- | --- |
| `check-preferences.mjs` | As seis abas, cada opção na aba certa, o rascunho preservado ao trocar de aba e os três atalhos de seção |
| Navegador | Um cenário em janela grande e outro em janela pequena, com a troca por teclado |
| Visual | Captura das seis abas no tema claro e no escuro, antes da entrega |

### Lido de verdade, na 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. Segunda atualização de 21/12/2026 da decisão 084, tarefa ABA-18.

| Ponto | Regra |
| --- | --- |
| Hoje | `isViewed`, em `runtime.js`, conta o terminal como visto com a vista montada, visível, a janela em foco e a sessão selecionada. Com a pessoa longe da mesa e o Cialai na frente, nada toca |
| Na 0.8.1 | Soma-se uma condição: houve tecla, clique, toque ou rolagem na janela do Cialai nos últimos 180 s |
| De onde vem | De `state.lastActivityAt`, que `noteActivity` já atualiza em `keydown`, `pointerdown`, `wheel` e no foco da janela. Não existe detector novo |
| O que muda junto | Tudo que lê `isViewed`: o som, a marca de atenção do card e do chip e o `viewed` do retrato que vai ao celular. Com a pessoa ausente, o celular também passa a avisar |
| Volta da pessoa | A primeira tecla ou clique depois da ausência volta a contar como visto e limpa a marca do terminal que está na tela, sem tocar som |
| Efeito conhecido | Quem fica olhando o terminal por mais de 180 s sem tocar em nada ouve o som e vê a marca. É o preço de não confundir janela aberta com pessoa presente |
| Celular | A mesma regra vale na página do celular, onde o toque conta |
| Testes | `terminal-alert-decision.test.cjs` e os testes de vista cobrem 179 s e 181 s sem interação, a volta com uma tecla e a janela sem foco |

### Computador acordado com agente trabalhando, na 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. Decisão 085, tarefa ABA-20.

| Ponto | Regra |
| --- | --- |
| Hoje | `tunnel/awake.rs` segura o repouso por inatividade só enquanto há celular conectado, com `network.keepAwakeWhilePaired`, que nasce desligada. Sem celular, um turno longo morre quando o computador dorme |
| Na 0.8.1 | Uma segunda razão de vigília: pelo menos um terminal local com o turno do agente ocupado |
| O que a vigília segura | Só o repouso por inatividade, como a de hoje. A tela pode apagar, e a tampa, o botão de energia e o comando de repouso continuam valendo |
| Turno em espera | Agente esperando aprovação não segura a máquina. Só o turno ocupado conta |
| Soltar | Sem nenhum turno ocupado, a vigília solta em até 30 s. Fechar o app solta na hora |
| Teto | Terminal sem saída por 30 minutos deixa de contar, mesmo marcado como ocupado, para um estado preso não segurar a máquina a noite toda |
| Broto | Só contam terminais locais. O Broto é outra máquina |
| Preferência | Uma opção nova em Preferências, ao lado de Manter acordado com celular conectado. As duas são independentes |
| Nome no sistema | Uma assertiva própria, com texto em ASCII, visível em `pmset -g assertions` no macOS e nos inibidores do Linux |
| Janela escondida | Conferido na revisão: a página para de pedir métricas com a janela escondida, e só ela alimentava a vigília. O Rust agora mede sozinho a cada 20 s com a opção ligada, pela mesma amostra com cache, então minimizar o Cialai não solta a vigília no meio do turno |
| Testes | Testes do Rust com a mesma fonte falsa de `awake.rs`: turno ocupado segura, espera não segura, fim do turno solta, teto de 30 minutos solta e preferência desligada não cria assertiva |
| Prova | `pmset -g assertions` no macOS, `powercfg /requests` no Windows e os inibidores no Linux, com um turno de verdade |

### Mais acontecimentos com som, na 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. A decisão está na atualização de 21/12/2026 da decisão 084 e a tarefa é a ABA-14. Os quatro acontecimentos nascem desligados no computador e não tocam na página do celular nesta versão. Os três da 0.8.0 não mudam.

| Acontecimento | Chave | Onde nasce | Som do Cialai |
| --- | --- | --- | --- |
| Agente começou a trabalhar | `working` | Mudança de turno em `runtime.js`, ao lado de aprovação e entregue: o turno passa a ocupado vindo de espera ou de entregue | Um toque curto e grave |
| Sino do terminal | `bell` | `signalAttention` com `bell` | Um toque agudo |
| Aviso do programa | `notify` | `signalAttention` com `notify`, que vem do OSC | Dois toques iguais |
| Terminal desconectado | `disconnected` | Terminal em uso que passa a `disconnected` sem a pessoa ter pedido | Três toques descendo |

Os tons são gerados como os da 0.8.0, por linhas novas em `ALERT_SOUNDS`. As notas saem da tarefa, aprovadas de ouvido pelo dono do produto.

| Regra | Valor |
| --- | --- |
| Vista | A mesma dos outros: à vista não toca. Quem manda o pedido olhando o terminal não ouve o começo. Ouve quem liberou o agente de outro lugar, como o celular |
| Sem turno anterior | Não toca, como já vale para aprovação e entregue. A primeira leitura do terminal e a volta da ponte não são mudança |
| Prioridade na rajada | Aprovação, erro, desconectado, aviso do programa, sino, entregue e, por último, começou a trabalhar |
| Sino e aviso em terminal com agente | Esperam 2,5 s, o tempo de uma leitura de turno. Se nesse prazo o mesmo terminal trouxer aprovação, entregue ou erro, toca só esse. Sem a espera, o sino do agente tocaria antes e a regra dos 5 s calaria a aprovação |
| Queda curta | O desconectado só toca se o terminal seguir caído depois de 5 s, prazo que cobre as três primeiras tentativas de reconexão, de 500 ms, 1 s e 2 s |
| Queda de todos | Vários terminais que caem no mesmo segundo viram um som só, pela rajada |
| O que não é queda | Sessão restaurada que abre desconectada, terminal que a pessoa fechou e saída com código, que já é erro ou encerramento |
| Broto | A conferir na tarefa se a queda de um Broto chega ao mesmo estado `disconnected`. Se chegar, toca o mesmo som |

| Ponto | Regra |
| --- | --- |
| Bloco `alerts` | Ganha `working`, `bell`, `notify` e `disconnected`, falsos por padrão, em `alert-decision.js`, em `desktop/preferences-model.js` e em `AlertsPreferences`, no `prefs.rs` |
| Quem atualiza | Campo ausente vale falso. As cinco chaves da 0.8.0 ficam como estavam |
| Celular | A página tem um interruptor só para o som, `alertSound`, em `cialai_terminals_layout`. Os quatro novos não tocam nela nesta versão, e os três da 0.8.0 seguem como estão |
| Seção Avisos | Sete linhas em dois grupos. Agentes: pede aprovação, entregou, começou a trabalhar. Terminal: erro, desconectado, sino, aviso do programa. Cada linha tem o interruptor e o botão de ouvir |
| Aviso nativo do celular | Não muda. Segue na ABA-11 |

### Som próprio por acontecimento, na 0.8.1

Implementado no branch da 0.8.1 em 21/12/2026, sem release. A decisão está na atualização de 21/12/2026 da decisão 084 e a tarefa é a ABA-15. Em cada um dos sete acontecimentos a pessoa escolhe entre o som do Cialai e um arquivo de áudio dela.

| Ponto | Regra |
| --- | --- |
| Escolha | Por acontecimento, na linha dele em Avisos: Som do Cialai ou Arquivo. O padrão é o som do Cialai |
| Limites | Até 10 s de duração e até 10 MB. Arquivo maior é recusado com aviso, sem corte automático, e a escolha anterior fica |
| Seleção | Diálogo de arquivo do sistema, aberto pelo Rust, com filtro de extensão. A página manda só a chave do acontecimento e recebe o nome e a duração |
| Conversão | Na hora da escolha o Rust decodifica o arquivo, confere a duração, junta os canais em um, mantém a taxa até 48 kHz, reduz a que passar disso e grava WAV de 16 bits. Não é a página que decodifica, porque o webview do AppImage só lê WAV, pela ABA-16. Depois disso, tocar não depende do formato original |
| Biblioteca | Decodificador em Rust puro, a escolher na tarefa. É dependência nova: hoje o `Cargo.toml` do desktop não tem biblioteca de áudio. A licença dela é conferida contra o Apache 2.0 do projeto |
| Volume | O pico do arquivo é igualado ao dos sons do Cialai na conversão. A preferência de volume vale igual para os dois |
| Onde fica | `alert-sounds/<chave>.wav`, na pasta de dados do app. Um arquivo por acontecimento, no máximo sete, cada um com menos de 1 MB |
| Preferência | `alerts.files`, um mapa por chave com o nome original e a duração. Chave presente toca o arquivo; ausente toca o som do Cialai |
| Caminhos | A chave vem de uma lista fechada. Nenhum caminho passa pela página, nem o de origem nem o de destino |
| Nome do arquivo | Mostrado como texto, nunca como HTML |
| Arquivo sumido ou ilegível | Toca o som do Cialai, sem erro na tela, e Avisos mostra que o arquivo não foi encontrado |
| Voltar ao som do Cialai | Apaga o arquivo guardado e tira a chave do mapa |
| Tocar | No macOS e no Windows o WAV sai pelo mesmo contexto de áudio dos tons. No Linux, pelo elemento de áudio com `blob:` que a 0.8.0 já usa. A política de conteúdo já libera `blob:` em `media-src` e não muda |
| Som comprido | Um som novo corta o anterior com saída suave, sem sobrepor. O som para quando a pessoa chega ao terminal que chamou. O botão de ouvir vira parar enquanto toca |
| Regras contra barulho | As mesmas. Os 5 s do mesmo terminal contam do começo do som |
| Custo parado | O áudio decodificado é solto quando o contexto suspende, 2 s depois do fim do som. Parado, o app gasta o mesmo que na 0.8.0 |
| Celular | A página do celular segue com os sons do Cialai. Arquivo próprio é do computador nesta versão |

Formatos aceitos:

| Formato | Extensões | Entra na 0.8.1 |
| --- | --- | --- |
| WAV | `.wav` | Sim |
| MP3 | `.mp3` | Sim |
| FLAC | `.flac` | Sim |
| Ogg Vorbis | `.ogg` e `.oga` | Sim |
| AIFF | `.aiff` e `.aif` | Sim. É o formato dos sons do próprio macOS |
| AAC | `.m4a` e `.aac` | Não. Ver os pontos em aberto |
| Opus | `.opus` | Não. Ver os pontos em aberto |

Como quem decodifica é o Rust, a lista é a mesma no macOS, no Windows e no Linux, e não depende do webview nem dos plugins do sistema. Ela é plano, não prova: só fecha com a biblioteca escolhida e um arquivo de cada formato convertido e tocado. Formato fora da lista é recusado com um aviso que sugere MP3 ou WAV. Vídeo fica fora.

| Onde | O que entra |
| --- | --- |
| `terminal-alert-decision.test.cjs` | Sete acontecimentos, prioridade nova, espera de sino e aviso em terminal com agente, queda curta e queda de todos |
| `terminal-alert-sound.test.cjs` | Tons novos e volta ao som do Cialai quando o arquivo falta |
| Testes do Rust | Um arquivo de cada formato convertido para WAV, limites de 10 s e de 10 MB, pico igualado, taxa reduzida e recusa de formato fora da lista |
| `prefs.rs` | Campos novos falsos por padrão, leitura de um `preferences.json` da 0.8.0 e recusa de chave fora da lista |
| `check-preferences.mjs` | Seção Avisos com as sete linhas e a escolha de som |
| Navegador | Cenário que escolhe um arquivo, ouve, fecha e abre o app, e volta ao som do Cialai |
| Sistemas | O mesmo arquivo de cada formato tocando no macOS, no Windows, no AppImage e no deb, e a gravação da saída do app como na 0.8.0 |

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
| Sino do terminal com som | Decidido em 21/12/2026: entra na 0.8.1 como opção desligada por padrão, pela ABA-14 | |
| Acontecimentos novos na página do celular | Ficar fora da 0.8.1, porque a página tem um interruptor só | Levar os quatro interruptores para a folha do celular |
| Padrão da vigília com agente trabalhando | Nascer ligada: só vale com turno ocupado, e a tampa continua pondo a máquina para dormir | Nascer desligada, como a vigília com celular conectado |
| Entregou antes de trabalhando na paleta | Manter a ordem única dos chips e do card | Na paleta, pôr entregou antes de trabalhando, porque é quem espera a pessoa |
| Onda no chip quando o som toca | Entrar na ABA-17: o chip do terminal que chamou solta um anel na cor da sessão, duas vezes, no instante do som | Não entrar. A marca do estado já diz de onde veio |
| M4A e AAC no som próprio | Ficar fora da 0.8.1. Embutir um decodificador de AAC no app pode exigir licença de patente, a conferir antes de aceitar | Aceitar só no macOS e no Windows, pelo decodificador do sistema, com a lista diferente no Linux |
| Opus no som próprio | Ficar fora da 0.8.1 | Entrar junto, se a biblioteca escolhida já decodificar |
| deb e rpm sem plugins de áudio | Conferir na ABA-16 se o app cai sem o `autoaudiosink` do sistema | Declarar os plugins de áudio como dependência dos pacotes |
| Servidor deixado rodando em segundo plano | Decidido em 27/12/2026: servidor com porta aberta deixa de contar depois de 15 s quieto, trabalho comum depois de 10 minutos, e o descartado só volta no próximo turno | |
| Comando em segundo plano num terminal sem agente | Ficar fora da ABA-23. Um terminal sem agente já mostra rodando pelo processo em primeiro plano | Contar os trabalhos do shell em segundo plano como rodando |
| Mudo do computador também na página do celular | Ficar separado: cada aparelho decide o próprio som | O botão do computador silencia também a página do celular aberta nele |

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
