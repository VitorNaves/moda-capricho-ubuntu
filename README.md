# Capricho — gestão da loja e vitrine virtual

Sistema único com duas áreas:

| Área | Endereço | Quem usa |
|---|---|---|
| **Vitrine pública** | `/` | Clientes: veem peças, fotos, tamanhos, cores, preços e vão para o WhatsApp/Instagram |
| **Sistema da loja** | `/admin/` | Equipe (com login): produtos, estoque, etiquetas, caixa, vendas e financeiro |

Os dois usam o **mesmo banco de dados**: o que a equipe cadastra/vende aparece na vitrine sem mexer em código.

---

## 1. O que você precisa

- **Node.js 20 ou mais novo** (https://nodejs.org). Verifique com `node -v`.
- **Leitor de QR Code** (opcional, mas recomendado): qualquer modelo USB ou Bluetooth que funcione como *teclado* (padrão da maioria). Ao ler, ele "digita" o código e aperta Enter; o caixa já foi feito para isso. Sem leitor, dá para digitar o código, buscar pelo nome ou usar a **câmera do celular/PC**.
- **Impressora de etiquetas** (opcional): térmica (tipo Elgin, Argox, Zebra, etc.) ou comum. Você informa o tamanho da etiqueta no sistema.
- **Hospedagem** (só se quiser a vitrine acessível na internet) — veja a seção 8.

## 2. Como executar

```bash
npm install
npm start
```

Abra **http://localhost:3000/admin/**.

No **primeiro início** o terminal mostra o usuário `admin` e uma **senha gerada** (anote). O sistema obriga a trocar a senha no primeiro login. Para escolher a senha inicial: `ADMIN_PASSWORD=minha-senha npm start` (veja `.env.example`).

Depois, em **Usuários**, crie uma conta para cada pessoa (perfil *Caixa* para quem só vende).

## 3. Perfis de acesso

| | Caixa | Gerente | Administrador |
|---|:-:|:-:|:-:|
| Registrar vendas, consultar peças e estoque | ✅ | ✅ | ✅ |
| Ver **custos e lucro** | ❌ | ✅ | ✅ |
| Cadastrar/editar produtos, entrada e ajuste de estoque, etiquetas | ❌ | ✅ | ✅ |
| Cancelar venda, registrar devolução, financeiro e histórico | ❌ | ✅ | ✅ |
| Dar desconto acima do limite | ❌ (limite configurável) | ✅ | ✅ |
| Usuários, configurações e backups | ❌ | ❌ | ✅ |

## 4. Rotina do dia a dia

### Cadastrar mercadoria nova
1. **Produtos → Cadastrar produto.** Preencha nome, categoria, custo, preço de venda e (se quiser) descrição, marca e fotos.
2. Escolha **tamanhos e cores** e informe a **quantidade de cada combinação**. Ex.: camiseta P/M/G × preto/branco = 6 variações, cada uma com **código e estoque próprios** (`CAP000123`).
3. Marque *Mostrar na vitrine* se quiser publicar. Pode ocultar depois.
4. Ao salvar, o sistema já abre **Etiquetas** com tudo selecionado.

### Etiquetas com QR Code
- **Etiquetas**: marque as peças, ajuste a quantidade de etiquetas de cada uma e confira a **prévia**.
- Informe o tamanho da sua etiqueta (ex.: 60×40 mm). O administrador pode salvar como padrão.
- Clique em **Imprimir**. Na janela do navegador escolha a impressora de etiquetas, **margens: nenhuma** e **escala: 100%**. Sai **uma etiqueta por página**.
- Para **reimprimir**, volte em Etiquetas (ou use o botão *Etiqueta* em Produtos/Estoque). Toda impressão fica no Histórico.
- O QR contém **somente o código da peça** (não é link nem pagamento). O código impresso vem sempre do banco, então corresponde à peça correta; e o caixa mostra nome/tamanho/cor ao ler, para conferência visual.

### Vender no caixa
1. **Caixa**. O campo de leitura já fica selecionado.
2. **Bipe** cada etiqueta: a peça entra na lista com nome, tamanho, cor e preço. Pode bipar várias.
3. Ajuste quantidades (+/−), remova itens com erro, aplique desconto (% ou R$) se precisar.
4. Escolha a **forma de pagamento** (em dinheiro, informe o valor recebido e veja o troco) e **Confirmar venda**.

Regras de segurança do caixa:
- **Bipar não mexe no estoque.** A baixa só acontece ao confirmar; cancelar a venda em andamento não altera nada.
- Leitura repetida em menos de 0,7 s é ignorada; o botão confirmar não duplica a venda (mesmo com duplo clique ou queda de internet).
- Não é possível vender mais do que há em estoque, mesmo com duas vendas ao mesmo tempo.
- Digitou um nome em vez de um código? Aparece uma lista para você escolher a peça certa.
- **Câmera:** botão *Câmera* (exige `https://` ou `localhost`).

### Estoque
- **Entrada**: chegou mercadoria. Pode informar novo custo (vendas antigas mantêm o custo da época).
- **Ajustar**: após contagem, informe a quantidade real e o **motivo** (obrigatório).
- **Histórico** de cada peça e aba **Movimentações** (entradas, vendas, ajustes, devoluções, cancelamentos, com usuário e horário).
- **Alertas**: peças abaixo do estoque mínimo aparecem no Painel e no filtro *Em alerta*.

### Cancelamentos e devoluções (Gerente/Admin)
- **Vendas → abrir a venda → Cancelar venda**: devolve tudo ao estoque e a venda deixa de contar nos relatórios.
- **Registrar devolução**: escolha os itens e a quantidade; o reembolso considera o desconto da venda. Se a peça voltou boa, ela retorna ao estoque; se estiver danificada, não volta (e o custo vira prejuízo).

### Financeiro
Filtros por período, categoria, produto e pagamento. Mostra faturamento, nº de vendas, valor médio, custo das mercadorias, **lucro bruto**, despesas, taxas e **lucro líquido**, mais gráfico diário, produtos mais vendidos e quadros por categoria/pagamento.

- **Lucro bruto** = faturamento − custo das peças vendidas.
- **Lucro líquido** = lucro bruto − despesas (aluguel, embalagens…) − taxas de cartão.
- Registre despesas em *Financeiro → Registrar despesa*. **Não** lance compra de mercadoria como despesa (o custo já entra quando a peça é vendida).
- Taxas de cartão: use **uma** das opções, a automática (percentuais em Configurações) **ou** lançar como despesa; as duas juntas contam em dobro.
- Com filtro de produto/categoria o lucro líquido não é exibido (despesas não pertencem a um produto).

### Vitrine pública
- Só aparece o que estiver **ativo e publicado**. Para esconder: edite o produto e desmarque *Mostrar na vitrine*.
- Peças sem estoque continuam visíveis, **claramente marcadas como indisponíveis**, e não têm botão de compra.
- A vitrine mostra apenas dados públicos: nome, descrição, preço, fotos, tamanhos/cores e disponibilidade. **Nunca** custo, código interno ou quantidade exata.
- **Link de compra:** em *Configurações* informe o WhatsApp da loja (padrão para todos os produtos). Para um produto específico, cole outro link (Instagram etc.) no cadastro dele. Nenhum código precisa ser alterado.
- Cada produto tem link compartilhável (`/#p=ID`).

## 4.1 Usar no celular (câmera e app Android)

Ao iniciar, o sistema abre **dois endereços**: `http://…:3000` (normal) e `https://…:3443` (com certificado próprio, gerado automaticamente em `data/certs/`). A câmera só funciona no `https://`, que aparece na janela do terminal com o IP do computador. O guia passo a passo (aviso do navegador, instalar o certificado no Android e instalar como app) está no `LEIA-ME-PRIMEIROS-PASSOS.txt`.

- O certificado é refeito sozinho se vencer ou se o IP do computador mudar. O arquivo público fica em `/certificado.crt`.
- Para desligar o HTTPS: `HTTPS=0`. Para mudar a porta: `HTTPS_PORT=3443`.
- O "app" é uma instalação pelo Chrome (PWA): ícone na tela inicial e tela cheia. Não é um APK da Play Store.

## 4.2 Servidor Ubuntu com Docker (produção)

`docker compose up -d --build` sobe o sistema (banco vazio) atrás de um Caddy, que faz o HTTPS. Configuração no `.env` (`DOMINIO`, `COOKIE_SECURE`, `ADMIN_PASSWORD`). Dados em `dados/` (banco, fotos e backups diários). Passo a passo em `LEIA-ME-UBUNTU.txt`; `ubuntu-setup.sh` instala o Docker e ajusta o firewall; `zerar-dados.sh` deixa o sistema zerado (guardando uma cópia).

## 5. Backup e recuperação

- O sistema faz **1 backup por dia automaticamente** (mantém os 30 mais recentes) em `data/backups/`.
- Em **Configurações → Backups**: criar agora e **baixar**. Guarde cópias **fora** do computador/servidor (pen drive, nuvem).
- Pela linha de comando: `npm run backup`.
- **Restaurar** (pare o sistema antes): `npm run restore -- capricho-AAAA-MM-DD-HH-MM-SS.db`. O banco atual é preservado antes da troca.
- As **fotos** ficam na pasta `uploads/`. Inclua-a nas suas cópias.

## 6. Segurança (o que está implementado)

- Login obrigatório; senhas guardadas com **bcrypt**; troca obrigatória no primeiro acesso; sessão por cookie `HttpOnly` + `SameSite=Strict`; bloqueio após 5 tentativas erradas (15 min).
- Permissões por perfil verificadas **no servidor** (esconder botão não é a única proteção).
- Custos e lucro nunca saem para o perfil Caixa nem para a área pública.
- Proteção contra requisições de outros sites, cabeçalhos de segurança (CSP etc.), validação do conteúdo real das fotos enviadas.
- Valores monetários em centavos inteiros (sem erros de arredondamento); estoque protegido por transação e por regra no banco (nunca negativo).
- Toda operação relevante grava **quem, quando e o quê** (aba *Histórico*).

**Limitações conhecidas:** não há recuperação de senha por e-mail (o administrador define uma nova em *Usuários*); não emite nota fiscal; o banco é SQLite (ótimo para uma loja, não para vários servidores ao mesmo tempo).

## 7. Testes

```bash
npm test
```
14 testes automatizados cobrem: login e permissões, SKU único por variação, estoque nunca negativo, vendas simultâneas da última peça, venda duplicada, cancelamento, devolução com desconto, ajuste, relatório de lucro, vitrine sem vazamento, upload de foto e backup.

## 8. Colocar a vitrine na internet

O sistema precisa rodar em um **servidor ligado o tempo todo** com **HTTPS**. Opções comuns:
- **Um VPS** (qualquer provedor) com Node 20, o app rodando via `pm2`/`systemd` e **Nginx + Let's Encrypt** na frente.
- **Plataformas** que rodam Node (Railway, Render, Fly.io…): **é indispensável um disco persistente** montado em `DATA_DIR` e `UPLOADS_DIR`; sem isso o banco e as fotos somem a cada atualização.

Em produção defina `COOKIE_SECURE=1` e (se houver proxy) `TRUST_PROXY=1`, aponte seu domínio para o servidor e configure backups externos.

> Rodar só no computador da loja funciona para o caixa e o estoque, mas a vitrine só ficaria visível para quem estiver na mesma rede.

## 9. Estrutura do projeto

```
server/        API, regras de negócio (estoque, vendas, financeiro), banco SQLite
  services/    estoque.js · vendas.js · financeiro.js · usuarios.js
public/loja/   vitrine pública
public/admin/  sistema da loja (login, caixa, produtos, estoque, etiquetas, financeiro…)
scripts/       backup e restauração
tests/         testes automatizados
data/ uploads/ banco, backups e fotos (criados automaticamente; faça backup)
```

## 10. Evoluções futuras previstas

A estrutura já separa produtos, variações e vendas, o que permite acrescentar depois **carrinho e pedidos pelo site**, nota fiscal e relatórios exportáveis sem refazer o cadastro.
