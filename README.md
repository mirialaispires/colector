# Colector

**Seu acervo de photocards e compras coletivas, organizado em um só lugar.**

Aplicação web para colecionadores de K-pop. Reúne wishlists por idol, progresso de aquisição e acompanhamento de compras coletivas (CEGs) — da primeira parcela à entrega.

[![Testes automatizados](https://github.com/mirialaispires/colector/actions/workflows/tests.yml/badge.svg)](https://github.com/mirialaispires/colector/actions/workflows/tests.yml)

**JavaScript · Node.js · SQLite · REST API · IndexedDB**

[Case de produto](docs/case-de-produto.md) · [Experimentar localmente](#experimentar-localmente) · [Arquitetura e decisões](#arquitetura-e-decisoes) · [Guia técnico completo](docs/guia-tecnico.md) · [Testes](#qualidade-e-testes)

![Tela inicial do Colector com progresso da wishlist, pastas de idols e compras de exemplo](docs/screenshots/inicio.png)

*Captura da aplicação em execução no modo local, com dados de exemplo.*

## O problema e a solução

Acompanhar photocards desejados, pagamentos, fretes e entregas em planilhas e mensagens diferentes torna difícil saber o que já foi conquistado e qual é a próxima etapa de uma compra.

O Colector combina os dois fluxos: uma coleção pessoal, organizada por idol e categoria, e um histórico de compras com etapas e parcelas. A interface tem identidade de desktop pessoal, e o projeto funciona tanto no navegador quanto com contas sincronizadas no servidor.

### Principais recursos

| Wishlist | Compras coletivas | Dados e continuidade |
| --- | --- | --- |
| Pastas por idol, categorias, prioridades e acompanhamento de aquisição. | Valores, parcelas, seis etapas de uma CEG e histórico de alterações. | Modo local, conta opcional, sincronização entre dispositivos e exportação XLSX. |

<details>
<summary>Ver mais da interface: coleção e acompanhamento de compras</summary>

### Wishlist por idol

![Coleção de exemplo com filtros, prioridades e estado de aquisição](docs/screenshots/wishlist.png)

### Acompanhamento de CEG

![Detalhe de uma compra de exemplo com etapas, parcelas e histórico](docs/screenshots/compra.png)

</details>

## Experimentar localmente

**Modo local:** abra `index.html` no navegador para conhecer a aplicação sem criar uma conta. Os dados ficam naquele navegador; na primeira execução, exemplos já vêm identificados e podem ser removidos.

**Modo com servidor:** com Node.js 22.12+ e npm, na pasta do repositório:

```bash
npm ci
npm start
```

Acesse [http://localhost:3000](http://localhost:3000) e crie uma conta de teste. O servidor grava os dados localmente em SQLite, sem exigir serviços externos. Não use informações pessoais no ambiente de demonstração.

> Para produção, recuperação de senha por e-mail e backups remotos, consulte os requisitos adicionais no [guia técnico](docs/guia-tecnico.md).

<a id="arquitetura-e-decisoes"></a>
## Arquitetura e decisões

```text
Interface web (HTML, CSS, JavaScript)
  ├── modo local ────────── IndexedDB / localStorage
  └── modo com conta ────── API HTTP Node.js
                                 ├── autenticação e sessões
                                 ├── sincronização incremental
                                 └── SQLite por usuário lógico
                                          └── backup consistente → S3 compatível (opcional)
```

- **Persistência:** a escolha de conta é opcional. O cliente detecta a API; sem servidor, usa armazenamento do navegador. Se houver conta, as alterações são sincronizadas e isoladas por usuário. Edições concorrentes do mesmo item usam a última gravação.
- **Segurança:** senhas com scrypt e sal, sessões por cookie HttpOnly/SameSite, tokens de recuperação de uso único e verificação de origem nas gravações. O fluxo de recuperação depende de SMTP configurado.
- **Continuidade dos dados:** snapshots SQLite são verificados antes de uso. A restauração só cria um banco novo em staging; não sobrescreve automaticamente o banco ativo. A automação e a cópia externa são opcionais e vêm desativadas.
- **Exportação:** o arquivo XLSX é gerado pelo próprio cliente, sem biblioteca de terceiros para esse recurso.

### Explore o código

| Módulo | Responsabilidade |
| --- | --- |
| [js/store.js](js/store.js) | Estado, dados de exemplo, persistência e operações da coleção. |
| [js/api.js](js/api.js) | Comunicação HTTP e detecção do modo local/remoto. |
| [server/server.js](server/server.js) | API, sessões, recuperação de senha e banco de dados. |
| [scripts/backup-lib.js](scripts/backup-lib.js) | Snapshots, validação de integridade, restauração e cópia externa. |
| [js/xlsx.js](js/xlsx.js) | Exportação XLSX. |

## Qualidade e testes

```bash
npm ci
npm test
```

A [suíte de testes](test/backup.test.js) cobre integridade e restauração de bancos, preservação de dados, inicialização em volume persistente e falhas de cópia externa em ambiente controlado.

[Histórico de testes no GitHub Actions](https://github.com/mirialaispires/colector/actions/workflows/tests.yml) · [Execução verificada](https://github.com/mirialaispires/colector/actions/runs/52649429154)

## Limitações e próximos passos

- Recuperação de senha exige uma configuração SMTP válida; a interface ainda não permite exclusão de conta.
- Cópia externa e automação de backup exigem configuração e teste no ambiente de hospedagem. Não são apresentadas como já habilitadas em produção.
- Próxima evolução: documentar uma restauração de ponta a ponta com ambiente isolado.

Para acompanhar o problema, o fluxo central e as decisões de engenharia, leia o **[case de produto](docs/case-de-produto.md)**.

Para instalação, variáveis de ambiente, arquitetura detalhada, operações de backup, rotas e organização dos arquivos, consulte o **[guia técnico completo](docs/guia-tecnico.md)**.

## Créditos e licença

Projeto de portfólio de [Miria Lais Pires](https://github.com/mirialaispires). O repositório ainda não contém um arquivo de licença; marcas e imagens de terceiros permanecem sob os direitos de seus respectivos titulares.

<sub>As capturas mostram o produto real em execução local e usam os registros e cartões de exemplo do projeto. Nenhuma informação pessoal de colecionadores foi publicada.</sub>
