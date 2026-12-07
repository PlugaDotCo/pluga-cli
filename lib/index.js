const { program, Option } = require('commander');
const cfonts = require('cfonts');

const json = require('./json');
const init = require('./init');
const test = require('./test');
const validate = require('./validate');

const { version, description } = json(`${__dirname}/../package.json`);

program
  .version(version, '-v, --version')
  .description(description);

program
  .command('init <app-path>')
  .description('Initializes a new Pluga app')
  .option('-n, --app-name [app-name]', 'App Name')
  .option('-G, --skip-git', 'Skip `git init`')
  .addOption(new Option('-t <test-suite>', 'Test suite').choices(['mocha', 'vitest']).default('vitest'))
  .action(init);

program
  .command('test [files-or-directories]')
  .description('Tests your app via mocha or vitest (auto-detected)')
  .action(test);

program
  .command('validate [targets...]')
  .description('Validates app.json and the meta of actions and triggers')
  .option('-s, --strict', 'Fail on warnings too')
  .option('-d, --dir <dir>', 'App folder, when no path is given', process.cwd())
  .addOption(new Option('-f, --format <format>', 'Output format').choices(['text', 'json']).default('text'))
  .addHelpText('after', `
Targets:
  (none)                         app, actions and triggers of the app
  app                            lib/app.json (or the meta of lib/index.js)
  action [names-or-paths...]     every action, or the ones given
  trigger [names-or-paths...]    every trigger, or the ones given
  <path...>                      any app, action or trigger folder or file

Examples:
  $ pluga validate
  $ pluga validate lib/actions/create_deal lib/triggers/new_deal
  $ pluga validate lib/actions/create_*
  $ pluga validate action create_deal
  $ pluga validate app`)
  // Usage errors exit with 2, like bad targets; 1 means the app has problems.
  .exitOverride((err) => process.exit(err.exitCode === 0 ? 0 : 2))
  .action(validate);

program.on('--help', () => {
  cfonts.say('Pluga CLI', { font: 'simple', colors: ['#27AAE1'] });
});

program.on('command:*', () => {
  const args = program.args.join(' ');
  console.error(`Invalid command: ${args}\nSee --help for available commands`);
  process.exit(1);
});

module.exports = program;
