# Vigia

Um farol que avisa quando um site cai. Cada site é uma casa numa vila à beira-mar, de noite. O facho do farol passa pela casa a cada consulta. Site lento tem a janela tremendo. Site fora do ar apaga a janela, o facho para em cima dele, fica vermelho, e o mar engrossa.

A cena é informação: a lista ao lado diz a mesma coisa em texto, e tudo funciona sem ela.

Quem abre o site vê uma vila de demonstração, com casas inventadas que caem e voltam sozinhas em poucos minutos. Quem cria conta cadastra os próprios endereços, vê 90 dias de história, publica uma página em `/p/...` e recebe aviso por webhook assinado.

`api/` é Fastify com Drizzle e PostgreSQL. `web/` é Angular 22 com Three.js.

## Buscar o endereço que um estranho digitou

O serviço faz requisição para qualquer endereço que alguém cadastrar. Sem cuidado, isso vira uma porta para dentro da rede do servidor: bastaria cadastrar `http://169.254.169.254` para ler as credenciais da nuvem.

Olhar só o texto da URL não resolve, porque um nome público pode apontar para um IP interno. Conferir o DNS antes e depois conectar pelo nome também não, porque a segunda resposta do DNS pode ser outra. Então:

1. O nome é resolvido uma vez, e todos os IPs que voltarem precisam ser públicos.
2. A conexão vai para o IP conferido, sem nova pergunta ao DNS.
3. Cada redirecionamento passa pela mesma conferência.

Só http e https, com limite de tempo e de tamanho, e o corpo da resposta nunca sai do servidor. O webhook usa o mesmo caminho. O código está em `api/src/network` e os casos de ataque estão nos testes ao lado.

## Quando uma falha vira queda

Uma falha sozinha não é queda. Depois da primeira, o Vigia consulta de novo em 10 segundos, e só a segunda falha seguida abre o incidente, que começa na hora da primeira. Um acerto encerra.

As consultas são reservadas no banco antes de começar, então dois processos não consultam o mesmo site. Se um processo morre no meio, a consulta volta para a fila em 30 segundos. Se o serviço fica horas parado, faz uma consulta por site e segue do agora, sem tentar recuperar as que perdeu.

## Dois jeitos de rodar, com promessas diferentes

**Num servidor comum**, a API tem um agendador próprio, que acorda a cada segundo e cumpre o intervalo de 1, 5 ou 15 minutos com ou sem alguém olhando. As mudanças chegam na tela na hora, por eventos do servidor (SSE).

**Na Vercel**, onde está a cópia pública, não existe processo vivo: a função acorda, responde e some. Quem toca a ronda é `POST /api/beat`, que consulta só o que está vencido, entrega os webhooks pendentes, resume as horas e apaga o que passou de 7 dias. Quem chama:

- A página de uma vila aberta e visível, a cada 4 segundos. Nesse caso o intervalo escolhido vale, e a queda aparece na tela em poucos segundos.
- Um fluxo do GitHub Actions (`.github/workflows/ronda.yml`), a cada 15 minutos, com três batidas seguidas para confirmar na hora uma primeira falha.

Então, com ninguém olhando, **a promessa na Vercel é de mais ou menos 15 minutos, não de 1**. O GitHub atrasa e às vezes pula execuções agendadas, e desliga o agendamento depois de 60 dias sem atividade no repositório. Uma queda curta entre duas rondas passa sem ser vista. Para vigiar algo que importa, use o servidor comum.

Os 15 minutos vêm do banco. O Postgres gratuito do Neon fica ligado até 400 horas por mês no menor tamanho e só dorme depois de 5 minutos parado. Uma ronda a cada 5 minutos não o deixaria dormir, e a cota acabaria por volta do dia 17.

A rota não pede senha porque não há o que ganhar com ela: não recebe nada, não devolve nada e não adianta consulta nenhuma. Chamar mil vezes dá no mesmo que chamar uma.

As casas da demonstração são uma função do relógio, então qualquer instância chega ao mesmo resultado. Depois de 2 minutos sem ronda, elas acordam do zero, para uma queda inventada de ontem não contar como um dia fora do ar.

## Rodar

Precisa de Node 22.22.3 ou mais novo. O banco de desenvolvimento é um Postgres embutido (PGlite), então não há o que instalar.

```sh
cd api
npm install
npm run dev
```

E em outro terminal:

```sh
cd web
npm install
npm start
```

O site abre em http://localhost:4207 e a API em http://localhost:3107. A vila de demonstração é criada na primeira subida.

Testes: `npm test` em cada pasta.

## Variáveis da API

| Nome | Para que serve |
| --- | --- |
| `DATABASE_URL` | Postgres de produção. Vazia, a API usa o PGlite em `api/.data` |
| `WEB_ORIGIN` | Endereço do site, o único aceito nas escritas. Padrão: `http://localhost:4207` |
| `NODE_ENV` | Com `production`, o cookie só trafega por HTTPS, e `DATABASE_URL` e `WEB_ORIGIN` passam a ser obrigatórias |
| `TRUSTED_PROXIES` | Quantos proxies ficam na frente da API. Sem isso, os limites enxergam o IP do proxy |
| `DEMO` | Com `off`, a vila de demonstração não é criada |
| `PORT` | Porta da API. Padrão: 3107 |

Num servidor comum, site e API precisam atender no mesmo domínio, com `/api` encaminhado para a API sem segurar a resposta, por causa dos eventos ao vivo. As outras rotas devolvem o `index.html` do build de `web/`. O PGlite é dependência de desenvolvimento, então `npm ci --omit=dev` basta.

Na Vercel, `vercel.json` publica o site como arquivo estático e a API como função (`api/index.js`). O build cria as tabelas e a demonstração. Só `DATABASE_URL` é obrigatória. `WEB_ORIGIN` vale `https://vigia-farol.vercel.app` se não for definida. Para ligar a ronda do GitHub Actions, crie a variável `SITE_URL` no repositório com o endereço do site. Sem ela, o fluxo não roda.

## Conferir a assinatura do webhook

Cada aviso leva o cabeçalho `x-vigia-signature: t=<segundos>,v1=<hex>`. O `v1` é o HMAC-SHA256 de `<t>.<corpo>` com o segredo mostrado ao ligar o webhook:

```js
const [t, v1] = header.split(',').map((part) => part.split('=')[1]);
const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
const valid = timingSafeEqual(Buffer.from(v1, 'hex'), Buffer.from(expected, 'hex'));
```

Recuse também `t` muito antigo, para ninguém reenviar um aviso velho.

## A cena

Casas, morro, pedras, barco e farol são geometria montada por código em `web/src/app/scene`. Não há foto nem modelo pronto. O Three.js só carrega depois da página, para quando a vila sai da tela e baixa a própria resolução em placa de vídeo fraca. Com `prefers-reduced-motion`, a cena é um quadro parado que muda quando a situação muda. Sem WebGL, entra uma ilustração.

Essa ilustração sai de `web/art/render.ts`, que desenha a mesma cena sem placa de vídeo, triângulo por triângulo, no Node. A madeira e o papel saíram dos SVGs da mesma pasta.

## Limites conhecidos

- Aviso só por webhook. E-mail fica para depois.
- Na Vercel, sem ninguém com a vila aberta, a ronda passa mais ou menos a cada 15 minutos.
- As consultas partem de um lugar só. Um problema na rede do servidor aparece como queda de todo mundo.
- Os dias do histórico viram à meia-noite de Brasília para todas as contas.
- O resultado de cada consulta é guardado por 7 dias. Depois disso fica a média por hora, por 90 dias.
- Cada conta tem até 5 vilas, com 12 casas cada.
- Sem WebGL, a ilustração mostra uma vila genérica. Qual casa caiu está na lista.
- Não há confirmação de e-mail nem recuperação de senha.
