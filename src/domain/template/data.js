// 模板数据：在 --json 白名单之上追加模板元信息，字段值原样透传，不做任何格式化
const { buildReportJson } = require("../report-json");
const { TEMPLATE_DATA_KEYS } = require("./schema");

function buildTemplateData({ model, data, projects }, { templateName, templateVersion } = {}) {
  const json = buildReportJson({ model, data, projects });
  const templateData = {};

  // 键序由 TEMPLATE_DATA_KEYS 固定，保留键排在末尾
  for (const key of TEMPLATE_DATA_KEYS) {
    if (key === "templateName") {
      templateData[key] = templateName;
    } else if (key === "templateVersion") {
      templateData[key] = templateVersion;
    } else {
      templateData[key] = json[key];
    }
  }

  return templateData;
}

exports.buildTemplateData = buildTemplateData;
