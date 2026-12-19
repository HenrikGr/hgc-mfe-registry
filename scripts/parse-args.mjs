export function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const keyValue = token.slice(2);
    if (keyValue.includes('=')) {
      const [key, value] = keyValue.split(/=(.*)/s);
      args[key] = value;
      continue;
    }
    const value = argv[index + 1];
    if (value && !value.startsWith('--')) {
      args[keyValue] = value;
      index += 1;
    } else {
      args[keyValue] = true;
    }
  }
  return args;
}
