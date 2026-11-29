# Colector

Organizador pessoal de photocards de K-pop e de compras por CEG. Front-end em HTML, CSS e JavaScript puro, com um servidor Node (sem dependências) que guarda contas e dados em SQLite.

## Funcionalidades

- Organize photocards por idol, com categorias, prioridades, fotos, acessórios e estado de aquisição.
- Acompanhe compras por CEG, incluindo etapas, parcelas e histórico. CEGs ativas aparecem primeiro; entre as concluídas, a finalização mais recente aparece antes.
- Use uma wishlist local ou crie uma conta para sincronizar os dados entre dispositivos.
- Exporte dados para `.xlsx` sem bibliotecas de terceiros.

## Tecnologias

- HTML, CSS e JavaScript sem framework no front-end.
- Node.js 22.5 ou superior e módulos nativos no servidor.
- SQLite (`node:sqlite`) para contas, sessões e dados sincronizados.

## Instalação e execução

É necessário ter Node.js 22.5 ou superior instalado. O projeto não possui dependências npm externas; não é necessário executar `npm install`.

```
npm start            # ou: node server/server.js   (precisa de Node 22.5 ou mais novo)
```

Abra http://localhost:3000. Para usar sem servidor, abra `index.html`; nesse modo, os dados ficam apenas no navegador e não são sincronizados.

### Configuração

O servidor não precisa de chaves de API ou outros segredos. As opções abaixo são variáveis de ambiente opcionais:

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta HTTP do servidor. |
| `DATA_DIR` | `./data` | Pasta do banco SQLite. Em hospedagem, configure-a para um volume persistente. |
| `COOKIE_SECURE` | automático | Defina `1` para exigir cookies HTTPS; também é ativado automaticamente quando o proxy informa HTTPS. |

Em PowerShell, por exemplo: `$env:PORT=3000; npm start`. Em macOS/Linux: `PORT=3000 npm start`. Em produção, use HTTPS e não publique nem versione o banco de dados ou arquivos de ambiente.

## Contas e banco de dados (acesso em qualquer dispositivo)

Cada pessoa cria uma conta (e-mail + senha). Wishlist, photocards (com acessório) e compras ficam no banco do servidor, ligados à conta, e aparecem em qualquer dispositivo em que ela entrar.

- **Banco:** `data/colector.db` (SQLite). Tabelas: `users`, `sessions`, `user_meta`, `idols`, `cards`, `cegs`, todas separadas por usuário. Faça backup copiando essa pasta (`colector.db`, `-wal`, `-shm`) com o servidor parado.
- **Segurança:** senhas só com hash (scrypt + sal); sessão por cookie HttpOnly/SameSite (30 dias), guardada só como hash; limite de tentativas de login; verificação de origem nas gravações; pasta `server/` e `data/` nunca são servidas.
- **Sincronização:** o site envia só o que mudou (alterações e remoções) e busca novidades ao voltar para a aba e a cada 30 s. Edições em itens diferentes feitas ao mesmo tempo em dois aparelhos se juntam; se o mesmo item for editado nos dois, vale a última gravação.
- **Hospedagem:** qualquer serviço que rode Node 22.5+ com disco persistente (Render, Railway, Fly.io, VPS). Aponte o disco/volume para `DATA_DIR`. Use HTTPS.
- **Sem servidor:** se `index.html` for aberto direto ou publicado como site estático, o app funciona em modo local (dados só naquele navegador, como antes). Na primeira conta criada num servidor, ele oferece copiar esses dados locais para a conta.
- Não há recuperação de senha por e-mail nem exclusão de conta pela interface (precisaria de envio de e-mail).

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

- Não há recuperação de senha por e-mail nem exclusão de conta pela interface.
- Os níveis de prioridade são Alta, Média e Baixa; os valores de compras são exibidos em reais (R$).
- Pastas de idols podem ser criadas, renomeadas e excluídas. Excluir uma pasta também remove os photocards dela, após confirmação.
- A wishlist inclui filtros por categoria, aquisição e prioridade.
