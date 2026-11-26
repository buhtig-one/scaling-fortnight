import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Ajv, type ErrorObject } from 'ajv';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const schema = JSON.parse(readFileSync(join(root, '.actor/dataset_schema.json'), 'utf8')) as { fields: object };
const validator = new Ajv({ allErrors: true, strict: false }).compile(schema.fields);

/** Validates a dataset row against `.actor/dataset_schema.json` and returns the errors (empty = valid). */
export function schemaErrors(row: unknown): ErrorObject[] {
    return validator(row) ? [] : [...(validator.errors ?? [])];
}
