const call = (name: string) => (...args: any[]): Promise<any> => (window as any).electron.call(name, ...args);
export const readTextFile = call("readTextFile"), readFile = call("readFile"), writeTextFile = call("writeTextFile"),
  writeFile = call("writeFile"), mkdir = call("mkdir"), remove = call("remove"), rename = call("rename"),
  copyFile = call("copyFile"), exists = call("exists"), readDir = call("readDir"), stat = call("stat");
