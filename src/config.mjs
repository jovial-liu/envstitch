import fs from 'node:fs/promises';
import path from 'node:path';

const CONFIG_FILES = ['.envstitch.json', 'envstitch.config.json'];

export async function loadConfig(projectRoot) {
  for (const name of CONFIG_FILES) {
    const file = path.join(projectRoot, name);
    try {
      const raw = await fs.readFile(file, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('config must be a JSON object');
      return {
        file: name,
        ignore: strings(parsed.ignore, 'ignore'),
        required: strings(parsed.required, 'required'),
        secretCheck: typeof parsed.secretCheck === 'boolean' ? parsed.secretCheck : undefined
      };
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw new Error(`${name}: ${error.message}`);
    }
  }
  return { file: null, ignore: [], required: [], secretCheck: undefined };
}

function strings(value, key) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) throw new Error(`${key} must be an array of strings`);
  return value;
}
