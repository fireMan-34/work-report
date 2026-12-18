const path = require("node:path");

const { t } = require("../../i18n");
const { repoRoot } = require("../../infra/repo-root");

const MAX_ATTEMPTS = 3;

function describe(identity) {
  if (identity.email) {
    return identity.name ? `${identity.name} <${identity.email}>` : identity.email;
  }
  return identity.name || identity.id;
}

function printIdentities(out, data) {
  out(t("identity.listTitle"));
  data.identities.forEach((identity, index) => {
    const marker =
      identity.id === data.defaultIdentityId ? t("identity.list.defaultMark") : "";
    out(
      t("identity.list.item", {
        index: index + 1,
        identity: describe(identity),
        id: identity.id,
        marker,
      }),
    );
  });
}

async function promptChoice(ask, err, question, parse) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const raw = await ask(question);
    const answer = String(raw == null ? "" : raw).trim();
    if (!answer || answer.toLowerCase() === "q") return { status: "cancel" };

    const value = parse(answer);
    if (value !== undefined) return { status: "ok", value };

    err(t("identity.flow.invalid", { remaining: MAX_ATTEMPTS - attempt }));
  }

  err(t("identity.flow.tooManyAttempts"));
  return { status: "fail" };
}

// 只负责交互选择并写 repoBindings，不改变 defaultIdentityId；取消/失败一律不落盘
async function runIdentityFlow(options = {}) {
  const isTTY =
    options.isTTY === undefined ? Boolean(process.stdin.isTTY) : Boolean(options.isTTY);
  const ask = options.ask;
  const load = options.load;
  const save = options.save;
  const out = options.out || console.log;
  const err = options.err || console.error;
  const repoKey =
    options.repoKey || repoRoot(process.cwd()) || path.resolve(process.cwd());

  if (!isTTY) {
    err(t("identity.flow.nonTTY"));
    return 2;
  }

  try {
    const data = await load();
    const identities = Array.isArray(data.identities) ? data.identities : [];
    if (identities.length === 0) {
      err(t("identity.flow.noIdentities"));
      return 2;
    }

    const boundIds = (data.repoBindings && data.repoBindings[repoKey]) || [];
    if (boundIds.length > 0) {
      const bound = identities
        .filter((identity) => boundIds.includes(identity.id))
        .map(describe)
        .join(", ");
      out(t("identity.flow.currentBinding", { identity: bound || boundIds.join(", ") }));
    }

    let selected;
    if (boundIds.length === 0 && identities.length === 1) {
      const answer = await promptChoice(
        ask,
        err,
        t("identity.flow.confirmSingle", { identity: describe(identities[0]) }),
        (value) => {
          const lower = value.toLowerCase();
          if (lower === "y" || lower === "yes") return identities[0];
          if (lower === "n" || lower === "no") return null;
          return undefined;
        },
      );
      if (answer.status === "fail") return 2;
      if (answer.status === "cancel" || answer.value === null) {
        out(t("identity.flow.cancelled"));
        return 0;
      }
      selected = answer.value;
    } else {
      printIdentities(out, data);
      const answer = await promptChoice(
        ask,
        err,
        t("identity.flow.choose"),
        (value) => {
          const index = Number(value);
          if (!Number.isInteger(index) || index < 1 || index > identities.length) {
            return undefined;
          }
          return identities[index - 1];
        },
      );
      if (answer.status === "fail") return 2;
      if (answer.status === "cancel") {
        out(t("identity.flow.cancelled"));
        return 0;
      }
      selected = answer.value;
    }

    data.repoBindings = { ...(data.repoBindings || {}), [repoKey]: [selected.id] };
    try {
      await save(data);
    } catch (error) {
      if (Number.isInteger(error && error.exitCode)) return error.exitCode;
      throw error;
    }
    out(t("identity.flow.bound", { identity: describe(selected) }));
    return 0;
  } catch (error) {
    if (
      error &&
      (error.code === "SIGINT" || error.signal === "SIGINT" || error.code === 130)
    ) {
      err(t("identity.flow.interrupted"));
      return 130;
    }
    throw error;
  }
}

exports.runIdentityFlow = runIdentityFlow;
