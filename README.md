# Pluga CLI [Beta]

Plataforma de aplicação da Pluga.

## Instalando

Pluga CLI é desenvolvida em Node.js `v24` e requer no mínimo a versão `v22.12`.

Exemplo de instalação com [nvm](https://github.com/creationix/nvm)

```sh
$ nvm install --lts=krypton
$ nvm use --lts=krypton
$ npm install -g pluga-cli
$ pluga --help
```

## Comandos

### init

```sh
$ pluga init path/to/my_app
```

O comando `init` inicia um novo Pluga app no caminho definido, com a estrutura
de pastas necessária e alguns exemplos de como configurar seu app.

A pasta raiz do app deve seguir o padrão *snake_case*, e será igual à
identificação do seu app na Pluga (ex: `$ pluga init pied_piper`).

Por padrão, o nome do seu app será a versão *CamelCase* do nome da pasta criada
(ex: "PiedPiper"). Você pode sobrescrever esse comportamento com a opção
`--app-name`.

Você pode escolher a suíte de testes do app com a opção `-t`:
`vitest` (padrão) ou `mocha` (ex: `$ pluga init pied_piper -t mocha`).

### test

```sh
$ pluga test
```

O comando `test` roda todos os testes do seu app, identificando automaticamente
a suíte usada: se o app tiver um `vitest.config.mjs`, roda com
[vitest](https://vitest.dev);
caso contrário, com [mocha](https://github.com/mochajs/mocha). Você pode adicionar um
[glob](https://en.wikipedia.org/wiki/Glob_%28programming%29) como parâmetro
para filtrar os testes que deseja rodar (ex: `$ pluga test test/triggers/*`).

### validate

```sh
$ pluga validate
```

O comando `validate` confere o `lib/app.json` e a `meta` de cada action e
trigger contra os schemas em [`schemas/`](schemas/README.md).

Sem argumentos, valida o app inteiro. Também aceita caminhos (o jeito mais
comum), globs e o tipo seguido de nomes:

```sh
$ pluga validate lib/actions/create_deal lib/triggers/new_deal
$ pluga validate lib/actions/create_*
$ pluga validate app
$ pluga validate action                 # todas as actions
$ pluga validate trigger new_deal
```

Além do schema, o comando confere:

- `key` repetida na mesma lista. Campos que se alternam por `rules.visible`
  e o `array` oculto que acompanha um `scoped_array` são permitidos.
- `helper_method` de um dropdown `remote` que não existe em `lib/helper_methods`.
- `depends_on` e `controller` apontando para um campo que não existe.
- O que só funciona em uma das listas: tipos de campo que não funcionam em
  `configuration_fields`, `controller` fora de action fields ou fora da seção do
  campo controlador, e a mesma key em `configuration_fields` e `action_fields`.

E avisa, sem falhar:

- propriedades `deprecated`, que nenhum código lê mais;
- `var` de `rules` que não é um campo da meta;
- `depends_on` entre action fields, que só funciona em parte, e `advanced` em
  configuration fields, que não faz nada;
- tipos de campo que a configuração de agentes, MCP e automações com IA não mostra;
- `{placeholder}` nas URLs do `app.json` sem campo de autenticação com esse nome.

Opções:

- `--strict`: falha também com avisos e quando algum pacote não está instalado.
  No CI, depois do `npm install`, isso indica uma dependência faltando no `package.json`.
- `--format json`: saída em JSON, para outras ferramentas. Cada problema traz o
  `pointer` (JSON Pointer) além do `path` legível. Alvos inválidos saem como
  `{"error": "..."}`.
- `--dir <pasta>`: pasta do app, quando não é a atual.

O código de saída é `0` quando tudo passa, `1` quando há erros (ou avisos, com
`--strict`) e `2` quando um alvo não existe ou a chamada é inválida (opção ou nome errado).

O que o código do app imprime ao ser carregado vai para o stderr, para não
misturar com o relatório.

Se um pacote usado pela meta não estiver instalado, o comando segue com um
substituto vazio e avisa no topo da saída. Valores montados com ele saem vazios,
então rode `npm install` antes para ter o resultado exato (no CI, depois da
instalação).
