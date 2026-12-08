// Creates a new game repository from this template and makes it ready for one agent to start.
// Usage:  node tools/new-game.mjs my-game [options]
//   --exclude "anything by the sea; racers"   settings or genres you do not want
//   --idea "a heist in a clockwork city"      your idea, rough or exact (or --idea-file notes.txt)
//   --ask                                     the agent asks you up to five questions before it starts
//   --into /some/folder                       where to put the new folder (default: beside the template)
//   --preview                                 print the prompt the agent would get, and create nothing
// Needs: Node 18 or later, git, and the GitHub CLI (gh) signed in. Works on Windows, macOS and Linux.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const fail = (msg) => { console.error(`FAILED: ${msg}`); process.exit(1); };
const out = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const step = (what, cmd, args) => {
  console.log(`== ${what}`);
  try { execFileSync(cmd, args, { stdio: 'inherit' }); } catch { fail(what); }
};

const args = process.argv.slice(2);
const opt = (flag, fallback) => {
  const i = args.indexOf(flag);
  if (i < 0) return fallback;
  const [, value] = args.splice(i, 2);
  if (!value) fail(`${flag} needs a value`);
  return value;
};
const templateDir = dirname(dirname(fileURLToPath(import.meta.url)));
const flag = (name) => { const i = args.indexOf(name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const exclude = opt('--exclude', 'nothing');
const ideaFile = opt('--idea-file', '');
const ideaText = (ideaFile ? readFileSync(resolve(ideaFile), 'utf8') : opt('--idea', '')).trim();
const ask = flag('--ask');
const preview = flag('--preview');

// The two paragraphs of PROMPT.md that depend on how the owner wants to steer the game.
const quoted = ideaText.split(/\r?\n/).map((line) => `  > ${line}`.trimEnd()).join('\n');
const idea = ideaText
  ? `The owner has one, given here in their own words:

${quoted}

  This outranks the preference for a familiar genre and the procedure above, but not the
  rule that the game must be your own: if the idea names an existing game, make your own
  game of that kind. Where it is specific, build that, and skip the steps of the procedure it has already
  decided. Where it is loose or half-formed, run the procedure inside it: list the different
  games it could become, score them, and draw among the best five. Start \`DESIGN.md\` by
  quoting the idea and saying which parts you took as decided and which you had to fill in.
  Never drop part of it silently; if part of it cannot be done at quality, say so in
  \`DESIGN.md\` and in the owner issue, and say what you did instead.`
  : 'None was given. The choice is yours, by the\n  procedure above.';
const questions = ask
  ? `The owner is present for the start of the first
  session and has asked to be consulted. Before you write \`DESIGN.md\`, ask them up to five questions, all at once, about
  whatever would most change what you build: genre, setting, tone, how it should control,
  what they would play it on. Offer choices where you can, and say which you would pick.
  Record the answers at the top of \`DESIGN.md\`. After that, work unattended as described
  everywhere else in this prompt, and do not ask again.`
  : `Ask none. Decide for yourself and record your reasons
  in \`DESIGN.md\`; the owner will tell you what they think once there is something to play.`;
const into = resolve(opt('--into', dirname(templateDir)));
const name = args[0];
if (args.length !== 1 || !/^[A-Za-z0-9._-]+$/.test(name)) {
  fail('usage: node tools/new-game.mjs <repository-name> [--exclude "text"] [--idea "text" | --idea-file file] [--ask] [--into folder]');
}
const fill = (text, owner) => text
  .replaceAll('{{OWNER}}', owner).replaceAll('{{REPO}}', name).replaceAll('{{EXCLUSIONS}}', () => exclude)
  .replaceAll('{{IDEA}}', () => idea).replaceAll('{{QUESTIONS}}', () => questions);
if (preview) {
  // Prints the prompt the agent would get, and creates nothing.
  console.log(fill(readFileSync(join(templateDir, 'PROMPT.md'), 'utf8'), 'your-account'));
  process.exit(0);
}
const target = join(into, name);
if (existsSync(target)) fail(`${target} already exists`);

let owner, template;
try { owner = out('gh', ['api', 'user', '--jq', '.login']); } catch { fail('gh is not signed in (run: gh auth login)'); }
try {
  template = out('git', ['-C', templateDir, 'remote', 'get-url', 'origin'])
    .replace(/^.*github\.com[:/]/, '').replace(/\.git$/, '');
} catch { fail('this template folder has no GitHub remote named origin'); }
const repo = `${owner}/${name}`;
console.log(`Template ${template} -> new repository ${repo} in ${target}`);

// Public, because GitHub Pages on a private repository needs a paid plan.
step('Create the repository from the template', 'gh', ['repo', 'create', repo, '--template', template, '--public']);

// GitHub fills a templated repository a moment after creating it, so wait for the files.
let ready = false;
for (let i = 1; i <= 12 && !ready; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  try { out('gh', ['api', `repos/${repo}/contents/PROMPT.md`, '--silent']); ready = true; }
  catch { console.log(`   waiting for GitHub to copy the template (${i}/12)`); }
}
if (!ready) fail('the new repository is still empty after a minute');

step('Clone it', 'git', ['clone', '--quiet', `https://github.com/${repo}.git`, target]);
step('Switch on GitHub Pages (built by the workflow)', 'gh',
  ['api', '-X', 'POST', `repos/${repo}/pages`, '-f', 'build_type=workflow', '--silent']);

console.log('== Fill in PROMPT.md and remove the template-only files');
const promptPath = join(target, 'PROMPT.md');
writeFileSync(promptPath, fill(readFileSync(promptPath, 'utf8'), owner));
rmSync(join(target, 'tools'), { recursive: true, force: true });
rmSync(join(target, 'README.md'), { force: true });

step('Stage', 'git', ['-C', target, 'add', '-A']);
step('Commit', 'git', ['-C', target, 'commit', '--quiet', '-m', 'Start: the prompt and setup for this game']);
step('Push (this starts the first deploy)', 'git', ['-C', target, 'push', '--quiet', 'origin', 'main']);

console.log(`
Ready: ${target}
Page:  https://${owner}.github.io/${name}/  (a placeholder until the agent's first deploy)
Ruled out: ${exclude}
Your idea: ${ideaText ? 'included in PROMPT.md' : 'none given; the agent chooses'}
Questions: ${ask ? 'the agent will ask you up to five before it starts, so stay for the first minutes' : 'none; the agent starts on its own'}

Before you start the agent:
  1. Open Blender with the MCP add-on connected (viewport sidebar, N key, Blender MCP tab:
     Start MCP Server) and Poly Haven ticked. Clear the scene by deleting objects;
     File > New switches the add-on's libraries off again.
  2. Read the "Tools on this machine" part of PROMPT.md and delete what you do not have.
  3. Open Claude Code in that folder (auto mode) and say:  Read PROMPT.md and begin.
  Later sessions:  continue`);
