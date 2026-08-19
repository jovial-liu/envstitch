export function renderHuman(result) {
  const { summary, findings } = result;
  const lines = [
    '',
    ' envstitch  Environment contract report',
    ` ${summary.sourceFiles} source files · ${summary.envFiles} env files · ${summary.used} used · ${summary.declared} declared`,
    ''
  ];
  if (findings.length === 0) lines.push(' ✓ No drift or committed secrets found.');
  for (const finding of findings) {
    const icon = finding.severity === 'error' ? '✗' : '⚠';
    lines.push(` ${icon} ${finding.name}  ${finding.file}:${finding.line}`);
    lines.push(`   ${finding.message}`);
  }
  lines.push('', ` ${summary.errors} errors · ${summary.warnings} warnings`, '');
  return lines.join('\n');
}

export function renderJson(result) {
  return JSON.stringify({ ...result, root: undefined }, (_key, value) => value === undefined ? undefined : value, 2);
}

export function renderSarif(result) {
  const rules = new Map();
  for (const finding of result.findings) {
    if (!rules.has(finding.type)) rules.set(finding.type, {
      id: finding.type,
      name: finding.type,
      shortDescription: { text: finding.message }
    });
  }
  return JSON.stringify({
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'envstitch', version: '0.1.0', informationUri: 'https://github.com/jovial-liu/envstitch', rules: [...rules.values()] } },
      results: result.findings.map((finding) => ({
        ruleId: finding.type,
        level: finding.severity === 'error' ? 'error' : 'warning',
        message: { text: `${finding.name}: ${finding.message}` },
        locations: [{ physicalLocation: { artifactLocation: { uri: finding.file }, region: { startLine: finding.line } } }]
      }))
    }]
  }, null, 2);
}

export function renderMarkdown(result) {
  const { summary, findings } = result;
  const lines = [
    '# envstitch report',
    '',
    `**${summary.errors} errors**, **${summary.warnings} warnings** · ${summary.used} used variables · ${summary.declared} declared variables`,
    ''
  ];
  if (findings.length === 0) lines.push('Everything looks good.');
  else {
    lines.push('| Severity | Variable | Location | Finding |', '| --- | --- | --- | --- |');
    for (const item of findings) lines.push(`| ${item.severity} | \`${item.name}\` | \`${item.file}:${item.line}\` | ${item.message} |`);
  }
  return lines.join('\n');
}
