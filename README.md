# Agente Suporte

Pílula no canto inferior direito da tela (mesmo visual do Assistente de Vendas) que consulta o Supabase do **Gestão Suporte** e avisa o técnico.
Somente leitura: não grava nada no Supabase. Não usa IA.

É um projeto separado do Assistente de Vendas (`C:\agentacesse`). Os dois não dependem um do outro.

## O que ele avisa

| Aviso | Quando |
|---|---|
| **Lembrete** | X minutos antes do horário de um procedimento ou SPED de hoje (padrão 15 min). |
| **Novo** | Um procedimento, SPED ou atualização passou a ser seu (criado ou atribuído a você). |
| **Reagendado** | A data ou o horário de um registro seu mudou. |
| **Resumo do dia** | Uma vez por dia, a partir da hora configurada (padrão 08:00), com os pendentes de hoje e os atrasados. |

Na primeira vez que o agente roda, ele só memoriza o que já existe e não avisa tudo como "novo".
Finalizado = procedimento *Concluído/Cancelado*, SPED *Corrigido/Entregue*, atualização *realizada*. É o mesmo critério da tela Início do Gestão Suporte.

## Como aparece na tela

- **Pílula** no canto inferior direito, sempre por cima e sem roubar o foco: `● Suporte · Nome  [3 hoje] [2 atrasados]  ⚙ –`.
- **Clique na pílula** para abrir ou fechar o cartão da **Agenda** (Hoje, Atrasados, Próximos dias).
- **Avisos** aparecem como cartões acima da pílula, até 3 por vez; os outros esperam (`+N`). Lembrete e resumo ficam até serem fechados; os outros somem em 25 s, e o mouse em cima pausa.
- **–** minimiza para a bandeja (perto do relógio). Minimizado, os avisos chegam como balão do Windows. Clique no ícone da bandeja para mostrar de novo.
- **⚙** ou **botão direito** na pílula/ícone: menu com verificar agora, configurações, som, iniciar com o Windows, sair da conta e encerrar.
- Login e configurações abrem numa janela à parte.

## Login e o que cada um vê

O técnico entra com o **mesmo e-mail e senha do Gestão Suporte**. A sessão fica salva e criptografada pelo Windows (safeStorage), então ele não precisa entrar de novo.
- **Técnico** vê só os registros do técnico vinculado ao seu usuário (vínculo por e-mail em Usuários → Técnico vinculado; senão, pelo nome do perfil). A RLS do Supabase já garante isso.
- **Admin**: na configuração, escolhe entre "Somente os meus", "Visão geral da equipe" ou "Automático" (os meus; se não tiver nenhum registro, visão geral). A visão geral mostra os totais e um quadro por técnico (pendentes hoje, atrasados, próximos), e o resumo do dia vira o resumo da equipe. Nela não há lembretes de horário, que são de cada técnico.
- **Consulta/Qualidade** não têm acesso a procedimentos, SPED e atualizações, então não recebem avisos.
- Um usuário inativado no Gestão Suporte é desconectado na próxima consulta.

O agente consulta a cada 60 s (configurável). Sem internet, ele mostra "Sem conexão" e tenta de novo a cada 30 s.

## Comandos

```bash
npm install
npm start            # abre o agente
npm run demo         # demonstração com dados falsos (sem Supabase)
npm run testar       # testes da lógica dos avisos
npm run empacotar    # gera dist/Agente Suporte Setup 1.0.0.exe
npm run icone        # regenera ui/icone.png
```

O instalador é por usuário, não pede administrador e cria um atalho na área de trabalho. Depois da instalação, o agente inicia com o Windows já na bandeja (dá para desligar nas configurações).

## Atualização automática

Os agentes instalados procuram versão nova nas Releases do GitHub ao abrir e a cada 4 horas (e na hora, pelo botão ⟳ da pílula ou pelo menu "Verificar atualizações"; se o técnico escolheu "Depois", o botão fica azul como "Nova versão").
Se acharem, perguntam ao técnico; se ele aceitar, baixam, instalam sem assistente e reabrem o agente. Se ele escolher "Depois", a pergunta volta na próxima verificação.

Para lançar uma versão:

```bash
git commit -am "o que mudou"
npm run lancar       # sobe a versão (1.0.0 → 1.0.1), cria a tag v1.0.1 e envia ao GitHub
```

A tag dispara `.github/workflows/release.yml`, que roda os testes, gera o instalador e publica a release. Configure `build.publish.owner`/`repo` no `package.json` com o seu repositório. O repositório precisa ser **público** para os agentes baixarem sem senha.

## Arquivos

```
main.cjs              processo principal: bandeja, janelas, sessão, ciclo de consulta
preload.cjs           ponte segura entre as janelas e o processo principal
app-config.json       endereço e chave pública (anon) do Supabase, copiados de C:\gestão_suporte\supabase-config.js
src/supabase.cjs      cliente mínimo do Supabase (login, renovação do token, leitura via REST)
src/avisos.cjs        regras dos avisos (sem rede, testável)
src/demo.cjs          dados falsos do modo demonstração
ui/overlay.*          pílula, agenda e cartões de aviso
ui/principal.*        janela de login e configurações
scripts/              testes, demo e gerador do ícone
```

Dados do usuário ficam em `%APPDATA%\Agente Suporte\`: `config.json`, `sessao.dat` (criptografada) e `estado-<usuário>.json` (o que já foi avisado).
Se o Supabase mudar de projeto, atualize o `app-config.json` antes de empacotar, ou ponha `supabaseUrl`/`anonKey` no `config.json` do usuário.

## Tabelas lidas

`perfis` (o próprio), `tecnicos`, `procedimentos`, `sped_corrections` e `atualizacoes` (só as não realizadas). A segurança é a RLS já existente do Gestão Suporte, e a chave anon sozinha não lê nada.

## Testes (variáveis de ambiente)

- `SUPORTE_DEMO=1` ativa os dados falsos. Também usa uma pasta de dados temporária.
- `SUPORTE_TESTE=1` usa a pasta de dados temporária, sem iniciar com o Windows.
- `SUPORTE_CAPTURA=<arquivo.png>` (com `SUPORTE_CAPTURA_MS`) salva a imagem da pílula (e da janela de login, se aberta) e fecha. `SUPORTE_CAPTURA_ABRIR=1` abre a agenda antes.
