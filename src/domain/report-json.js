// JSON 报告：白名单序列化，只输出编码与事实，不含本地化文案
const SCHEMA_VERSION = 1;

function pickIdentityConfig(data) {
  const bindings = {};
  for (const key of Object.keys((data && data.repoBindings) || {})) {
    bindings[key] = [...data.repoBindings[key]];
  }

  return {
    defaultIdentityId:
      typeof (data && data.defaultIdentityId) === "string" ? data.defaultIdentityId : null,
    identities: (Array.isArray(data && data.identities) ? data.identities : []).map((identity) => ({
      id: identity.id,
      name: identity.name,
      email: identity.email,
      label: identity.label,
    })),
    repoBindings: bindings,
  };
}

function pickProjectIdentity(identity) {
  return {
    source: identity.source,
    ids: [...(identity.ids || [])],
    authors: (identity.authors || []).map((author) => ({
      name: author.name,
      email: author.email,
    })),
    exact: Boolean(identity.exact),
  };
}

function pickProject(project) {
  return {
    path: project.path,
    name: project.name,
    identity: pickProjectIdentity(project.identity),
  };
}

function pickItem(event) {
  if (event.kind === "note") {
    return {
      type: "note",
      order: event.order,
      at: event.at,
      content: event.content,
    };
  }

  return {
    type: "commit",
    order: event.order,
    at: event.at,
    hash: event.hash,
    project: event.project,
    subject: event.subject,
    tag: event.tag || "",
    noise: event.noiseKind || null,
  };
}

function buildReportJson({ model, data, projects }) {
  const itemsByDate = new Map(model.days.map((day) => [day.date, []]));
  for (const event of model.events) {
    const items = itemsByDate.get(event.date);
    if (items) items.push(pickItem(event));
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    period: {
      kind: model.period.kind || null,
      startDate: model.period.startDate,
      endDate: model.period.endDate || null,
      days: model.period.days,
    },
    identity: pickIdentityConfig(data),
    projects: projects.map(pickProject),
    days: model.days.map((day) => ({
      date: day.date,
      items: itemsByDate.get(day.date),
    })),
    stats: {
      dayCount: model.stats.dayCount,
      noteCount: model.stats.noteCount,
      commitCount: model.stats.commitCount,
      noiseCount: model.stats.foldedCount,
      noiseByKind: model.stats.foldedByKind.map((item) => ({
        kind: item.kind,
        count: item.count,
      })),
    },
    warnings: model.warnings.map((warning) => ({
      code: warning.code,
      params: { ...warning.params },
    })),
    degraded: model.degraded,
  };
}

exports.SCHEMA_VERSION = SCHEMA_VERSION;
exports.buildReportJson = buildReportJson;
