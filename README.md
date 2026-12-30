# Trackfy

Uma plataforma para descobrir e acompanhar filmes, séries e animes. Salve títulos na sua lista, registre avaliações, marque episódios assistidos e receba recomendações baseadas no seu histórico.

## Recursos

- Catálogo de filmes, séries e animes com dados do TMDB.
- Busca, páginas de detalhes e conteúdos populares.
- Lista pessoal, status de visualização e avaliação de títulos.
- Acompanhamento de episódios e seção “Continuar assistindo”.
- Recomendações personalizadas para usuários autenticados.
- Contas, sessões seguras em cookies `httpOnly` e migração da lista anônima.

## Tecnologias

- Next.js 16, React 19 e TypeScript
- Tailwind CSS
- MongoDB com driver nativo
- TanStack Query
- TMDB API

## Pré-requisitos

- Node.js 20 ou superior
- MongoDB local ou MongoDB Atlas
- Credenciais da API do TMDB

## Como executar

1. Instale as dependências:

   ```bash
   npm install
   ```

2. Crie o arquivo `.env.local` a partir do exemplo:

   ```bash
   Copy-Item .env.example .env.local
   ```

3. Preencha as variáveis no `.env.local`:

   ```env
   TMDB_ACCESS_TOKEN="seu-token-de-leitura-do-tmdb"
   TMDB_API_KEY="sua-chave-da-api-do-tmdb"
   MONGODB_URI="mongodb://127.0.0.1:27017"
   MONGODB_DB="trackfy"
   ```

4. Opcionalmente, inicie o MongoDB com Docker:

   ```bash
   npm run db:up
   ```

5. Inicie o ambiente de desenvolvimento:

   ```bash
   npm run dev
   ```

Abra [http://localhost:3000](http://localhost:3000) no navegador.

## Comandos úteis

```bash
npm run lint       # verifica o código com ESLint
npm run typecheck  # verifica os tipos TypeScript
npm run build      # gera a build de produção
npm run db:up      # inicia o MongoDB via Docker
npm run db:down    # para o MongoDB via Docker
```

## Testar o streaming com vídeo público

No PC que vai executar o app, tenha Git, Node.js 22 LTS ou superior e acesso ao MongoDB configurado no projeto. No Linux/macOS, também é necessário Python 3.11+ como `python3`; no Windows o executável do yt-dlp já inclui Python. O `npm ci` baixa o yt-dlp automaticamente. Não é necessário instalar FFmpeg para este teste: o player reproduz os formatos e o áudio separado diretamente.

Com seu trabalho local salvo, atualize o branch do streaming:

```bash
git fetch origin
git switch majapi/5984c1b5
git pull --ff-only origin majapi/5984c1b5
```

Se as dependências ainda não estiverem instaladas para o lockfile atual, rode `npm ci`. Mantenha suas configurações no `.env.local`, incluindo `MONGODB_URI` e `MONGODB_DB=trackfy`. O seed lê os mesmos arquivos de ambiente do `next dev`; ele não precisa de chave TMDB.

```bash
npm run seed:public-video
npm run dev
```

Abra **http://localhost:3000/assistir/747261636b66797075620003** e clique em Play para assistir a **Big Buck Bunny**, vídeo público da Blender no YouTube (`aqz-KE-bpKQ`). A URL também é impressa pelo seed. Não é necessário entrar na conta Trackfy nem importar `youtube-cookies.txt`.

O seed só insere documentos em `channels`, `videos` e `movies`, sem atualizar, apagar ou criar índices. Pode rodar novamente: os mesmos IDs não são duplicados. Se houver conflito com um ID ou índice existente, ele para e preserva os registros; uma execução interrompida pode deixar parte dos três registros novos, e a próxima continua de onde parou. O filme é inserido por último.

O vídeo depende da disponibilidade do YouTube e do acesso de rede do PC. Se o player mostrar vídeo indisponível, confira a saída do `npm run dev` e a versão do yt-dlp. Um vídeo público não precisa de cookies de login, mas o YouTube pode exigir verificação em algumas redes; não use as credenciais da conta Trackfy para contornar isso.

## Streaming em produção

O site fica na Vercel e o vídeo sai de outro servidor, `stream.trackfy.com`, que roda este mesmo app com `STREAMING_SERVER=1` e só responde `/api/stream`, `/api/media` e `/api/health`. Um push na `main` publica os dois.

O acesso é fechado: só assiste a conta liberada, e só os vídeos liberados. Sem configuração, ninguém assiste. As duas listas ficam no ambiente do servidor de streaming (parâmetro cifrado `/majapi/apps/trackfy-streaming/env` na AWS):

- `STREAMING_ALLOWED_USERS`: ids das contas (`users._id`), separados por vírgula, ou `*` para qualquer conta que tenha entrado no site. O e-mail não serve, porque o cadastro não o confirma.
- `STREAMING_ALLOWED_VIDEOS`: ids dos vídeos no YouTube, separados por vírgula. Libere só o que vocês têm direito de exibir.

Com `STREAMING_TEST_TITLE=1`, o servidor cadastra o Big Buck Bunny (o mesmo de `npm run seed:public-video`) para testar o player em produção. Ele só toca para quem estiver nas duas listas.

O add-on do Stremio (`/api/stremio`) não tem login, por isso só responde no desenvolvimento local.

Depois de mudar o ambiente, reaplique-o no app `trackfy-streaming` do Workbench Cloud.

A sessão do YouTube fica no disco do servidor, com cópia cifrada em `/majapi/apps/trackfy-streaming/youtube-session`. O servidor salva nela os cookies que o YouTube troca. Para fazer um login novo, grave o arquivo exportado nesse parâmetro: o servidor o adota em até 15 minutos. Uma vez por dia ele atualiza o yt-dlp e testa um vídeo privado; `https://stream.trackfy.com/api/health/session` responde 503 quando a sessão precisa ser refeita.

No desenvolvimento local (`npm run dev`) o player toca direto, sem login e sem as listas.

## API

As rotas de acompanhamento, autenticação e integração com o catálogo ficam em `app/api`. A documentação dos endpoints e detalhes da persistência estão em [BACKEND.md](BACKEND.md).

## Créditos

Os dados de filmes, séries e animes são fornecidos pela [TMDB](https://www.themoviedb.org/). Este produto usa a API do TMDB, mas não é endossado ou certificado pelo TMDB.
