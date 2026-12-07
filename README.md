# Colector

![Colector · Coleções e compras coletivas](docs/capa.png)

O Colector organiza photocards de K-pop, listas de desejos e compras coletivas (CEGs). A aplicação permite começar com dados locais e usar uma conta quando for necessário sincronizar entre dispositivos.

**Stack:** HTML, CSS, JavaScript, Node.js e SQLite. Usa Nodemailer na recuperação de senha e o AWS SDK numa opção de backup compatível com S3.

**Para explorar o código:** [API e sessões](server/server.js) · [Cliente e sincronização](js/api.js) · [Testes de backup](test/backup.test.js)

## Início rápido

    npm ci
    npm start

Abra <http://localhost:3000>. Use Node.js 22.5 ou superior para rodar a aplicação. As rotinas de backup exigem Node.js 22.12 ou superior. Use npm test para executar a suíte do projeto.

## Decisões técnicas

A interface em JavaScript usa armazenamento local no modo sem servidor e conversa com o backend HTTP quando existe uma conta. O SQLite separa os dados por usuário. O backup valida a integridade da cópia, e a restauração cria um arquivo em um destino separado do banco ativo.

## Próxima melhoria

Documentar o fluxo de restauração com um exemplo totalmente local e registrar capturas usando apenas dados de exemplo e imagens com autorização de uso.

## Funcionalidades

- Organize photocards por idol, com categorias, prioridades, fotos, acessórios e estado de aquisição.
- Acompanhe compras por CEG, incluindo etapas, parcelas e histórico. CEGs ativas aparecem primeiro; entre as concluídas, a finalização mais recente aparece antes.
- Use uma wishlist local ou crie uma conta para sincronizar os dados entre dispositivos.
- Exporte dados para `.xlsx` sem bibliotecas de terceiros.

## Tecnologias

- HTML, CSS e JavaScript sem framework no front-end.
- Node.js 22.5 ou superior no servidor.
- SQLite (`node:sqlite`) para contas, sessões e dados sincronizados.
- Nodemailer para recuperação de senha; AWS SDK para armazenamento S3-compatível de backups.

## Instalação e execução

É necessário ter Node.js 22.5 ou superior instalado para executar o Collector. Os comandos de backup exigem Node.js 22.12 ou superior para abrir o SQLite somente para leitura.

```
npm install
npm start
```

Abra http://localhost:3000. Para usar sem servidor, abra `index.html`; nesse modo, os dados ficam apenas no navegador e não são sincronizados.

### Configuração

O Collector funciona sem credenciais externas. As opções abaixo são variáveis de ambiente opcionais:

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta HTTP do servidor. |
| `DATA_DIR` | `./data` | Pasta do banco SQLite. Em produção, configure um caminho absoluto para o volume persistente; a pasta precisa existir antes da inicialização. |
| `COOKIE_SECURE` | automático | Defina `1` para exigir cookies HTTPS; também é ativado automaticamente quando o proxy informa HTTPS. |
| `NODE_ENV` | — | Use `production` na hospedagem; o servidor exige um `DATA_DIR` absoluto e existente, e recusa um banco existente sem as tabelas centrais. |
| `ALLOW_EMPTY_DATABASE` | `0` | Opt-in temporário (`1`) para inicializar intencionalmente um arquivo SQLite existente mas vazio/incompleto. Remova depois. |

Em PowerShell, por exemplo: `$env:PORT=3000; npm start`. Em macOS/Linux: `PORT=3000 npm start`. Em produção, use HTTPS e não publique nem versione o banco de dados ou arquivos de ambiente.

## Contas e banco de dados (acesso em qualquer dispositivo)

Cada pessoa cria uma conta (e-mail + senha). Wishlist, photocards (com acessório) e compras ficam no banco do servidor, ligados à conta, e aparecem em qualquer dispositivo em que ela entrar.

- **Banco:** `data/colector.db` (SQLite). Tabelas: `users`, `sessions`, `user_meta`, `idols`, `cards`, `cegs`, todas separadas por usuário. Em produção, se o arquivo ainda não existir, o servidor cria o esquema nesse `DATA_DIR` já existente; não cria a pasta nem usa um caminho alternativo. Bancos existentes sem as tabelas centrais continuam sendo recusados. Use o comando de backup consistente abaixo; não copie o arquivo SQLite ativo nem seus arquivos WAL/SHM manualmente.
- **Segurança:** senhas só com hash (scrypt + sal); sessão por cookie HttpOnly/SameSite (30 dias), guardada só como hash; limite de tentativas de login; verificação de origem nas gravações; pasta `server/` e `data/` nunca são servidas.
- **Recuperação de senha:** tokens aleatórios de uso único, armazenados como hash e válidos por 30 minutos. A tabela `password_reset_tokens` é criada de forma aditiva (`CREATE TABLE IF NOT EXISTS`); a redefinição mantém scrypt e encerra as sessões da conta.
- **E-mail:** configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` e `APP_BASE_URL` nas variáveis de ambiente da hospedagem, usando os dados SMTP fornecidos pelo serviço de e-mail. `APP_BASE_URL` deve ser a URL HTTPS pública do site (HTTP só é aceito para localhost). A porta 465 usa TLS direto; outras portas exigem STARTTLS, exceto SMTP em loopback local. Sem essas variáveis, o servidor inicia normalmente, mas a recuperação fica indisponível.
- **Sincronização:** o site envia só o que mudou (alterações e remoções) e busca novidades ao voltar para a aba e a cada 30 s. Edições em itens diferentes feitas ao mesmo tempo em dois aparelhos se juntam; se o mesmo item for editado nos dois, vale a última gravação.
- **Hospedagem:** qualquer serviço que rode Node 22.5+ com disco persistente (Render, Railway, Fly.io, VPS). Aponte o disco/volume para `DATA_DIR`. Use HTTPS.
- **Sem servidor:** se `index.html` for aberto direto ou publicado como site estático, o app funciona em modo local (dados só naquele navegador, como antes). Na primeira conta criada num servidor, ele oferece copiar esses dados locais para a conta.
- A recuperação de senha depende da configuração SMTP descrita acima; não há exclusão de conta pela interface.

## Backups e restauração

O backup é **manual e a automação vem desativada**. Nenhum backup de produção foi criado ou configurado por este repositório. O recurso só se torna automático depois de a hospedagem, o volume persistente, as variáveis S3 e `BACKUP_AUTOMATION_ENABLED=1` serem configurados e testados.

`npm run backup -- create` cria, em `BACKUP_DIR`, um snapshot SQLite consistente usando `VACUUM INTO`, valida `integrity_check`, chaves estrangeiras e tabelas centrais, e cria também um ZIP do código. O ZIP exclui `.env` (mas permite `.env.example`), dados, bancos, `node_modules`, `.git`, backups e logs. Arquivos locais recebem permissões restritas em sistemas POSIX. Se o upload S3 falhar, os snapshots locais permanecem intactos e o comando retorna falha. Depois do upload, cada objeto é verificado por tamanho, metadado SHA-256 e leitura de volta com novo cálculo SHA-256.

| Variável | Obrigatória para | Descrição |
|---|---|---|
| `BACKUP_DIR` | Backup | Diretório persistente para arquivos locais. Deve ficar fora do diretório do código publicado. |
| `BACKUP_S3_BUCKET` | Cópia externa | Bucket existente; não é criado pelo programa. |
| `BACKUP_S3_REGION` | Cópia externa | Região exigida pelo provedor S3-compatível. |
| `BACKUP_S3_ENDPOINT` | Opcional | Endpoint HTTPS do provedor; HTTP só é aceito para localhost em testes. |
| `BACKUP_S3_ACCESS_KEY_ID` | Opcional | Chave de acesso. Defina junto com `BACKUP_S3_SECRET_ACCESS_KEY`, ou use uma role/credencial do ambiente. |
| `BACKUP_S3_SECRET_ACCESS_KEY` | Opcional | Segredo da chave; nunca coloque em arquivos versionados ou logs. |
| `BACKUP_S3_SESSION_TOKEN` | Opcional | Token temporário, usado somente junto às duas variáveis de chave. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` | Alternativa opcional | Variáveis padrão lidas pela cadeia de credenciais do AWS SDK se as variáveis `BACKUP_S3_*` de chave não forem definidas. Uma role do ambiente também pode ser usada. |
| `BACKUP_S3_PREFIX` | Opcional | Prefixo de objetos; padrão `colector`. |
| `BACKUP_S3_FORCE_PATH_STYLE` | Opcional | `1`/`true` para provedores que exigem URLs path-style; por padrão é ativado quando há endpoint customizado. |
| `BACKUP_AUTOMATION_ENABLED` | Opcional | Padrão `0`. Só use `1` depois de validar manualmente volume, destino externo e scheduler. |

Comandos:

```
npm run backup -- create
npm run backup -- list
npm run backup -- list --remote
npm run backup -- verify colector-<id>.sqlite
npm run backup -- restore colector-<id>.sqlite --to <novo-arquivo-de-staging> --confirm
npm run backup -- restore --s3-key colector/<id>/colector-<id>.sqlite --to <novo-arquivo-de-staging> --confirm
```

`create` mantém todas as cópias e não executa limpeza automática. Sem variáveis S3, o snapshot local ainda é produzido, mas a execução termina com código diferente de zero e informa que a cópia offsite está incompleta. `restore` exige `--confirm`, destino novo e diretório pai existente; valida o banco antes de publicar o arquivo de staging, recusa destino dentro de `DATA_DIR` ou do código e nunca sobrescreve o banco ativo. A promoção de staging para produção é deliberadamente manual: primeiro confirme contas e coleções em ambiente isolado, faça um backup do banco atual, pare o serviço, confirme o caminho do volume e só então execute uma troca aprovada pelo administrador. O procedimento automatizado não troca nem apaga o banco original.

### Ativação segura no Railway

1. Confirme no painel Railway qual volume persistente está realmente anexado ao serviço e qual é seu ponto de montagem. Configure `DATA_DIR` com o caminho absoluto desse ponto (por exemplo, `/data`). O diretório precisa existir antes da inicialização; sem ele, o serviço falha em vez de criar dados no sistema de arquivos do deploy.
2. Configure `BACKUP_DIR` em uma pasta do volume persistente, fora do diretório de deploy (por exemplo, uma subpasta dedicada do ponto de montagem). Confirme espaço livre e permissões.
3. Crie o bucket S3-compatível fora do Railway. Configure criptografia em repouso, controle de acesso restrito, versionamento se disponível e política de retenção que mantenha pelo menos 30 cópias diárias. A aplicação não apaga objetos. Conceda somente permissões necessárias de listar, gravar e ler; não conceda exclusão.
4. Cadastre as variáveis acima diretamente no painel da hospedagem. Não as inclua no Git, em `.env` publicado ou no frontend.
5. Com `BACKUP_AUTOMATION_ENABLED=0`, execute um backup manual no mesmo contexto do serviço que tem acesso ao volume. Verifique a cópia local e a cópia S3; restaure uma cópia para um caminho temporário fora de `DATA_DIR` e valide-a sem apontar o serviço para ela.
6. Configure o comando de inicialização do serviço para `npm start`. Só então defina `BACKUP_AUTOMATION_ENABLED=1`. Se já houver um banco, cada inicialização fará backup local e externo antes de iniciar o servidor; se ainda não houver arquivo SQLite no volume vazio, o backup prévio é pulado e o esquema é inicializado no próprio volume. Se o backup de um banco existente ou a verificação remota falhar, o processo novo não inicia. O agendamento diário roda às 02:00 UTC; em caso de falha, preserva a cópia local e tenta novamente no próximo horário diário.
7. Mantenha uma única réplica do serviço com SQLite. Confirme no painel que o volume e o bucket são persistentes e faça uma restauração isolada de teste antes de considerar a automação operacional.

O backup diário é executado pelo processo do servidor; portanto, depende de a instância estar ativa e de o volume persistente e o bucket estarem acessíveis. Os arquivos não são removidos automaticamente, logo é necessário monitorar o espaço do volume e a política de retenção do bucket. Alterações estruturais futuras devem manter o backup pré-inicialização; migrations destrutivas exigem autorização explícita e não devem ser executadas automaticamente no startup. O banco e o código têm ciclos separados: o ZIP do código não contém o SQLite nem arquivos de ambiente.

## Estrutura

```
index.html
css/   tokens.css (cores, fontes, espaçamentos) · base.css (shell e navegação) · components.css · pages.css
server/ server.js (contas, sessões, API e SQLite)
data/  banco SQLite local (gerado em execução; ignorado pelo Git)
js/    api.js (fala com o servidor) · auth.js (tela de acesso) · util.js (DOM, ícones, formatação) · store.js (dados e ações) · ui.js (janelas, modais, formulários)
       xlsx.js (exportação .xlsx sem biblioteca) · app.js (rotas e shell)
       pages/ home.js · wishlist.js · cegs.js
assets/ img/ (imagens usadas no site) · originals/ (arquivos originais)
```

Rotas: `#/` (Início) · `#/wishlist` · `#/wishlist/:idol` · `#/cegs` · `#/cegs/:compra`

As fontes DM Sans e IBM Plex Mono vêm do Google Fonts; sem internet, o site usa fontes do sistema.

## Elementos gráficos (assets/)

```
assets/originals/  arquivos enviados, sem nenhuma alteração
assets/img/        versões prontas para o site (mesmo desenho, fundo transparente, margens vazias cortadas)
```

| Arquivo | Onde aparece |
|---|---|
| logo-gato.png | logo, ao lado do nome "colector" (topo e aba do navegador) |
| cursor-pata-32.png / -64.png | cursor do mouse (hotspot em 16,14); não é usado em telas de toque |
| icone-caixa-ceg.png | seção Minhas CEGs (barra lateral e barra inferior do celular) |
| pasta-rosa.png | seção Wishlist e pastas de idols alternadas |
| pasta-fechada.png | pastas de idols alternadas |
| pasta-aberta.png | pasta do idol aberto no momento e "Todas as pastas" |
| icone-lixeira.png | todas as ações de excluir |
| textura-fundo.png | fundo do site (bloco de 28×28 px que se repete) |

Para trocar uma imagem, substitua o arquivo em `assets/img/` mantendo o nome.

## Acessórios dos photocards (assets/img/holders/)

Cada photocard pode ter um acessório decorativo, escolhido no formulário de edição (campo "Acessório"). "Sem" deixa o photocard sem acessório. O enfeite aparece só no cartão da wishlist, sempre centralizado no topo do cartão, sobre a borda superior (30% acima e 70% sobre o photocard), sem tocar no check, no nome nem na foto original.

| Conjunto | Arquivos | Itens |
|---|---|---|
| Cerâmica | ceramica-01 … 23 | 23 |
| Botões | botao-01 … 28 | 28 |
| Papelaria (clipes, tachinhas, fitas) | papelaria-01 … 29 | 29 |
| Curativos | curativos-01 … 16 | 16 |
| Comidas | comidas-01 … 27 | 27 |
| Adesivos | adesivos-01 … 16 | 16 |
| Selos | selos-01 … 14 | 14 |

- As folhas enviadas estão intactas em `assets/originals/` (`*-folha.jpg`). Cada item foi recortado em PNG individual, com fundo transparente e a proporção original.
- O `curativos-16` é o par dólar + euro: na folha o dólar cobre o meio do curativo de 50 euros, então ele não tem como ser recortado sozinho sem inventar a parte escondida. O dólar sozinho é o `curativos-01`.
- As tachinhas da Papelaria (03, 05, 06, 11, 13, 15, 21 e 28) foram giradas nos PNGs para a agulha apontar sempre para baixo, como se estivessem espetadas no cartão. A folha original continua intacta em `assets/originals/`.
- O acessório é gravado no photocard como o campo opcional `holder` (ex.: `"botao-04"`). Photocards sem o campo continuam sem acessório. As chaves nunca mudam: folhas novas só acrescentam itens ao fim da lista em `HOLDER_SETS` (`js/store.js`).

## Dados

No modo local, os dados ficam no navegador (IndexedDB, com fallback para localStorage). Com uma conta no servidor, ficam no SQLite e são sincronizados entre dispositivos. Cada compra é um registro independente, com as próprias etapas, parcelas e histórico.

- `idols[]` → `{ id, name }`
- `cards[]` → `{ id, idolId, image, name, reference, category, priority, acquired, acquiredAt, holder? }`
- `cegs[]` → `{ id, name, store, product, value, mode, installments{ total, payments[] }, stages{ payment, intl, fees, domestic, tracking, delivery }, history[] }`

Os dados de exemplo (marcados como "exemplo") são criados na primeira abertura e podem ser removidos no Início.

## Escopo e limitações

- Não há exclusão de conta pela interface.
- Os níveis de prioridade são Alta, Média e Baixa; os valores de compras são exibidos em reais (R$).
- Pastas de idols podem ser criadas, renomeadas e excluídas. Excluir uma pasta também remove os photocards dela, após confirmação.
- A wishlist inclui filtros por categoria, aquisição e prioridade.

## Licença

O repositório ainda não contém um arquivo de licença. Os direitos sobre imagens, marcas e outros materiais de terceiros pertencem aos respectivos titulares.
