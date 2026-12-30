# Colector · Case de produto

> Um organizador de coleções com continuidade dos dados, do navegador ao servidor.

[Voltar ao projeto](../README.md) · [Guia técnico](guia-tecnico.md)

![Interface da demonstração local](screenshots/inicio.png)

## Contexto

Colecionadores acompanham itens desejados, parcelas, fretes e etapas de entrega em lugares diferentes. O Colector reúne wishlist, pastas por idol, prioridades e compras coletivas (CEGs) em uma interface de desktop pessoal. O desafio é preservar o acervo sem obrigar o usuário a criar uma conta ou depender de um serviço externo.

## Fluxo central: salvar uma alteração na coleção

1. O cliente identifica se existe uma API com suporte a contas.
2. No modo local, o estado é salvo pelo navegador. No modo com conta, o cliente calcula as alterações e envia registros atualizados, exclusões e metadados à API autenticada.
3. O servidor aplica as operações em uma transação SQLite, considerando o usuário da sessão, e incrementa a revisão.
4. O cliente consulta a revisão e atualiza seu estado quando necessário. Em caso de falha no envio, existe uma tentativa posterior de sincronização.

```mermaid
flowchart TD
  UI["Alteração na coleção"] --> MODE{"Modo de uso"}
  MODE -->|Local| IDB["IndexedDB / localStorage"]
  MODE -->|Com conta| API["API autenticada"]
  API --> TX["Transação por usuário"]
  TX --> DB[("SQLite")]
  DB --> REV["Revisão dos dados"]
  REV --> UI
  DB -.-> SNAP["Snapshot opcional"]
  SNAP -.-> STAGE["Restauração em staging"]
```

**Exemplo verificável:** a aplicação pode enviar somente os cartões adicionados/alterados e removidos. A função `applyChanges` aplica os registros com o identificador do usuário e grava a nova revisão na mesma transação. Confira [estado e sincronização](../js/store.js), [cliente HTTP](../js/api.js) e [servidor](../server/server.js).

## Decisões e trade-offs

| Decisão implementada | Benefício | Limite |
| --- | --- | --- |
| Modo local e modo com conta | Permite experimentar sem cadastro e usar sincronização quando houver servidor. | Os dados exclusivamente locais dependem do armazenamento do navegador. |
| Sincronização incremental com revisão | Evita reenviar a coleção inteira em cada alteração e permite detectar mudanças. | Conflitos no mesmo registro seguem a última gravação; não há resolução colaborativa sofisticada de conflitos. |
| Sessões e isolamento lógico por usuário | As operações remotas são vinculadas à identidade autenticada. | Recuperação de senha depende de SMTP configurado; não se trata de uma auditoria de segurança formal. |
| Snapshots verificados e restauração em staging | Os backups são verificados e a operação não substitui automaticamente o banco ativo. | Backup externo e automação precisam ser configurados e verificados na hospedagem. |

## Engenharia de continuidade dos dados

O módulo de backup usa `VACUUM INTO` para criar um snapshot SQLite, executa `PRAGMA integrity_check` e registra tamanho e hash SHA-256 em um manifesto. Quando configurada, a cópia externa é lida e verificada. A restauração exige um destino novo de staging.

A suíte [backup.test.js](../test/backup.test.js) testa snapshots consistentes, falha de envio externo sem perda do snapshot local, verificação da cópia, preservação de registros e proteção do banco ativo. A automação usa ambientes isolados e não comprova que backups externos estejam habilitados em produção.

![Acompanhamento de compras coletivas](screenshots/compra.png)

## O que avaliar no código

- [Persistência e sincronização do cliente](../js/store.js).
- [API e transações por usuário](../server/server.js).
- [Snapshots e restauração](../scripts/backup-lib.js) e [testes de continuidade](../test/backup.test.js).
- [Exportação XLSX](../js/xlsx.js), implementada no cliente.

## Qualidade, demonstração e limites

O projeto inclui testes automatizados de continuidade de dados e [GitHub Actions](https://github.com/mirialaispires/colector/actions/workflows/tests.yml). Pode ser explorado sem servidor, com dados de exemplo, ou com o backend local.

Não foram verificadas métricas de uso, recuperação em produção ou desempenho em escala. Os testes existentes concentram-se no backup e na inicialização; uma suíte específica de autenticação, isolamento e sincronização é uma próxima melhoria.

## Evoluções propostas

- Adicionar testes de contrato para sincronização concorrente, autenticação e isolamento entre contas.
- Documentar um exercício completo de recuperação em ambiente isolado.
- Melhorar a observabilidade das falhas de sincronização e a gestão de conflitos.

[Experimentar localmente](../README.md#experimentar-localmente)
