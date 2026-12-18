const crypto = require("node:crypto");
const path = require("node:path");

const chalk = require("chalk");
const readline = require("node:readline");

const { getRepoRoot, resolveProjectIdentity } = require("../../infra/git");
const { formatCreatedAt, readData, saveData } = require("../../infra/store");
const { t } = require("../../i18n");
const { withLangOption } = require("../lang");
const { runIdentityFlow } = require("./identity-flow");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function describe(identity) {
  if (identity.email) {
    return identity.name ? `${identity.name} <${identity.email}>` : identity.email;
  }
  return identity.name || identity.id;
}

function identityKey(identity) {
  return identity.email ? identity.email.toLowerCase() : identity.name;
}

function findIdentity(data, target) {
  const value = String(target == null ? "" : target).trim();
  const index = Number(value);
  if (Number.isInteger(index) && index >= 1 && index <= data.identities.length) {
    return data.identities[index - 1];
  }
  return data.identities.find((identity) => identity.id === value) || null;
}

function generateIdentityId(identities) {
  const used = new Set(identities.map((identity) => identity.id));
  let id;
  do {
    id = `id_${crypto.randomBytes(8).toString("hex")}`;
  } while (used.has(id));
  return id;
}

function printIdentities(data) {
  console.log(chalk.blue(`\n${t("identity.listTitle")}`));
  data.identities.forEach((identity, index) => {
    const marker =
      identity.id === data.defaultIdentityId ? t("identity.list.defaultMark") : "";
    console.log(
      t("identity.list.item", {
        index: index + 1,
        identity: describe(identity),
        id: identity.id,
        marker,
      }),
    );
  });
  console.log("");
}

function createAskSession() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let pending = null;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    rl.close();
  };

  rl.on("SIGINT", () => {
    if (pending) {
      const error = new Error("SIGINT");
      error.code = "SIGINT";
      pending.reject(error);
      pending = null;
    }
    close();
  });

  return {
    ask(question) {
      return new Promise((resolve, reject) => {
        pending = { resolve, reject };
        rl.question(question, (answer) => {
          pending = null;
          resolve(answer);
        });
      });
    },
    close,
  };
}

// readline 只在 TTY 且首次提问时创建，非 TTY 不会触碰 stdin
async function runInteractive() {
  let session = null;
  const ask = (question) => {
    if (!session) session = createAskSession();
    return session.ask(question);
  };

  try {
    return await runIdentityFlow({
      isTTY: Boolean(process.stdin.isTTY),
      ask,
      load: readData,
      save: saveData,
    });
  } finally {
    if (session) session.close();
  }
}

function applyExitCode(code) {
  if (Number.isInteger(code) && code !== 0) process.exitCode = code;
}

async function whoamiAction() {
  const identity = await resolveProjectIdentity(process.cwd());
  const source = t(`git.list.source.${identity.source}`);
  console.log(t("identity.whoami.source", { source }));

  if (identity.authors.length > 0) {
    console.log(
      t("identity.whoami.authors", {
        authors: identity.authors.map(describe).join(", "),
      }),
    );
  } else {
    console.log(
      t(identity.source === "all" ? "identity.whoami.all" : "identity.whoami.none"),
    );
  }

  if (identity.ids.length > 0) {
    console.log(t("identity.whoami.ids", { ids: identity.ids.join(", ") }));
  }
}

function registerIdentityCommand(program) {
  const identity = program
    .command("identity")
    .description(t("identity.description"))
    .action(async () => {
      applyExitCode(await runInteractive());
    });

  withLangOption(identity);

  const list = identity.command("list").description(t("identity.list.description"));
  withLangOption(list).action(async () => {
    const data = await readData();
    if (data.identities.length === 0) {
      console.log(chalk.yellow(t("identity.list.empty")));
      return;
    }
    printIdentities(data);
  });

  const add = identity
    .command("add")
    .argument("<name>", t("identity.add.argument.name"))
    .argument("[email]", t("identity.add.argument.email"))
    .description(t("identity.add.description"));
  withLangOption(add).action(async (name, email) => {
    const trimmedName = String(name == null ? "" : name).trim();
    const trimmedEmail = String(email == null ? "" : email).trim();

    if (!trimmedName) {
      console.error(chalk.red(t("identity.add.error.nameRequired")));
      process.exitCode = 2;
      return;
    }
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      console.error(chalk.red(t("identity.add.error.emailInvalid", { email: trimmedEmail })));
      process.exitCode = 2;
      return;
    }

    const data = await readData();
    const candidate = { name: trimmedName, email: trimmedEmail };
    if (data.identities.some((item) => identityKey(item) === identityKey(candidate))) {
      console.error(
        chalk.red(t("identity.add.error.duplicate", { identity: describe(candidate) })),
      );
      process.exitCode = 2;
      return;
    }

    const created = {
      id: generateIdentityId(data.identities),
      name: trimmedName,
      email: trimmedEmail,
      label: "",
      createdAt: formatCreatedAt(new Date()),
    };
    data.identities.push(created);
    await saveData(data);
    console.log(
      chalk.green(t("identity.add.added", { identity: describe(created), id: created.id })),
    );
  });

  const use = identity
    .command("use")
    .argument("<id|index>", t("identity.use.argument.target"))
    .description(t("identity.use.description"));
  withLangOption(use).action(async (target) => {
    const data = await readData();
    const selected = findIdentity(data, target);
    if (!selected) {
      console.error(chalk.red(t("identity.use.error.notFound", { target })));
      process.exitCode = 2;
      return;
    }
    data.defaultIdentityId = selected.id;
    await saveData(data);
    console.log(chalk.green(t("identity.use.used", { identity: describe(selected) })));
  });

  const bind = identity
    .command("bind")
    .argument("[targets...]", t("identity.bind.argument.targets"))
    .option("--remove", t("identity.bind.option.remove"))
    .description(t("identity.bind.description"));
  withLangOption(bind).action(async (targets, options) => {
    if (!options.remove && targets.length === 0) {
      applyExitCode(await runInteractive());
      return;
    }

    const data = await readData();
    const repoKey = (await getRepoRoot(process.cwd())) || path.resolve(process.cwd());
    const resolved = [];

    for (const target of targets) {
      const selected = findIdentity(data, target);
      if (!selected) {
        console.error(chalk.red(t("identity.bind.error.notFound", { target })));
        process.exitCode = 2;
        return;
      }
      if (!resolved.some((identity) => identity.id === selected.id)) {
        resolved.push(selected);
      }
    }

    if (options.remove) {
      if (targets.length === 0) {
        delete data.repoBindings[repoKey];
        await saveData(data);
        console.log(chalk.green(t("identity.bind.removedAll")));
        return;
      }

      const removeIds = new Set(resolved.map((identity) => identity.id));
      const remaining = (data.repoBindings[repoKey] || []).filter((id) => !removeIds.has(id));
      if (remaining.length > 0) {
        data.repoBindings[repoKey] = remaining;
      } else {
        delete data.repoBindings[repoKey];
      }
      await saveData(data);
      console.log(
        chalk.green(
          t("identity.bind.removed", {
            identities: resolved.map(describe).join(", "),
          }),
        ),
      );
      return;
    }

    data.repoBindings[repoKey] = resolved.map((identity) => identity.id);
    await saveData(data);
    console.log(
      chalk.green(
        t("identity.bind.bound", {
          identities: resolved.map(describe).join(", "),
        }),
      ),
    );
  });

  const whoami = identity.command("whoami").description(t("identity.whoami.description"));
  withLangOption(whoami).action(whoamiAction);
}

exports.registerIdentityCommand = registerIdentityCommand;
exports.whoamiAction = whoamiAction;
