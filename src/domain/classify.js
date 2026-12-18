// 噪音识别：只做可复现的推断，宁可保留也不误删
// 已知限制：冲突整段取一边（结果树等于某个父）与干净合并在 git 层面无法区分，故不识别；
// squash / rebase 后的提交没有可靠信号，默认全部保留。

const { t } = require("../i18n");

// 自动快照名单可按项目调整：作者或提交者命中 actors，且 subject 完全匹配
const DEFAULT_SNAPSHOT_RULES = {
  actors: ["traeagent"],
  subjects: ["feat: update workspace"],
};

const TAG_KEYS = {
  merge: "classify.merge",
  "merge-conflict": "classify.mergeConflict",
};

const NOISE_KEYS = {
  empty: "classify.noise.empty",
  "redundant-merge": "classify.noise.redundantMerge",
  duplicate: "classify.noise.duplicate",
  snapshot: "classify.noise.snapshot",
};

function noiseLabel(kind) {
  const key = NOISE_KEYS[kind];
  return key ? t(key) : "";
}

function matchesSnapshot(commit, rules) {
  if (!rules.subjects.includes(commit.subject)) return false;
  return [commit.authorName, commit.committerName].some(
    (name) => name && rules.actors.includes(name),
  );
}

// 被合并侧的非 merge 提交若都已在候选集内，说明合并只是汇总，不产生新信息
function isRedundantMerge(detail, known) {
  const side = detail.sideCommits || [];
  return side.every((hash) => known.has(hash));
}

function commitTime(commit) {
  const time = new Date(commit.committerDate).getTime();
  return Number.isNaN(time) ? 0 : time;
}

// 保留最早一条：先比提交时间，再比 hash，保证结果稳定
function compareByRecency(a, b) {
  const diff = commitTime(a) - commitTime(b);
  return diff !== 0 ? diff : String(a.hash).localeCompare(String(b.hash));
}

// commits 按调用方给定的顺序（时间正序）传入
function classifyCommits(commits, { details = new Map(), snapshotRules = DEFAULT_SNAPSHOT_RULES } = {}) {
  const list = Array.isArray(commits) ? commits : [];
  const known = new Set(list.map((commit) => commit.hash));
  const folded = new Map();
  const labels = new Map();
  const tags = new Map();

  for (const commit of list) {
    const detail = details.get(commit.hash) || {};

    if (commit.parents.length === 1 && detail.empty) {
      folded.set(commit.hash, { kind: "empty", label: noiseLabel("empty") });
      continue;
    }
    if (matchesSnapshot(commit, snapshotRules)) {
      folded.set(commit.hash, { kind: "snapshot", label: noiseLabel("snapshot") });
      continue;
    }
    if (commit.parents.length > 1) {
      if (isRedundantMerge(detail, known)) {
        folded.set(commit.hash, {
          kind: "redundant-merge",
          label: noiseLabel("redundant-merge"),
        });
      } else {
        const hasCombined = (detail.combinedFiles || []).length > 0;
        const tag = hasCombined ? "merge-conflict" : "merge";
        labels.set(commit.hash, t(TAG_KEYS[tag]));
        tags.set(commit.hash, tag);
      }
    }
  }

  // 跨分支重复：subject 与 patch-id 同时相同，只保留最早一条；patch-id 缺失时不判重
  const byPatch = new Map();
  for (const commit of list) {
    if (folded.has(commit.hash) || commit.parents.length > 1) continue;
    const patchId = (details.get(commit.hash) || {}).patchId;
    if (!patchId) continue;
    const key = `${commit.subject}\u0000${patchId}`;
    if (!byPatch.has(key)) byPatch.set(key, []);
    byPatch.get(key).push(commit);
  }
  for (const group of byPatch.values()) {
    if (group.length < 2) continue;
    for (const commit of group.slice().sort(compareByRecency).slice(1)) {
      folded.set(commit.hash, { kind: "duplicate", label: noiseLabel("duplicate") });
    }
  }

  const kept = [];
  const noise = [];
  for (const commit of list) {
    const info = folded.get(commit.hash);
    if (info) {
      noise.push({ commit, kind: info.kind, label: info.label });
    } else {
      kept.push({ commit, label: labels.get(commit.hash) || "", tag: tags.get(commit.hash) || "" });
    }
  }

  return { kept, folded: noise };
}

// 折叠提示：已折叠 3 条噪音：自动快照 2、空提交 1
function summarizeFolded(folded) {
  const counts = new Map();
  for (const item of folded) {
    counts.set(item.label, (counts.get(item.label) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => t("classify.foldedItem", { label, count }))
    .join(t("classify.foldedSeparator"));
}

exports.DEFAULT_SNAPSHOT_RULES = DEFAULT_SNAPSHOT_RULES;
exports.NOISE_KEYS = NOISE_KEYS;
exports.TAG_KEYS = TAG_KEYS;
exports.classifyCommits = classifyCommits;
exports.summarizeFolded = summarizeFolded;
