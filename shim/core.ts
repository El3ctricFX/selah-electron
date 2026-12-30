const e = () => (window as any).electron;
export const invoke = <T = any>(name: string, args?: any): Promise<T> => e().call(name, args);
export const convertFileSrc = (p: string, _protocol?: string) => "asset://localhost/" + encodeURIComponent(p);
