declare module 'saxen' {
  export interface ParserOptions {
    proxy?: boolean;
  }

  export type AttrGetter = () => Record<string, string>;
  export type DecodeFn = (str: string) => string;
  export type ContextGetter = () => { line: number; column: number; data: string };

  export class Parser {
    constructor(options?: ParserOptions);
    ns(namespaces?: Record<string, string>): this;
    on(
      event: 'openTag',
      listener: (
        elementName: string,
        attrGetter: AttrGetter,
        decodeEntities: DecodeFn,
        selfClosing: boolean,
        getContext: ContextGetter
      ) => void
    ): this;
    on(
      event: 'closeTag',
      listener: (
        elementName: string,
        decodeEntities: DecodeFn,
        selfClosing: boolean,
        getContext: ContextGetter
      ) => void
    ): this;
    on(
      event: 'text',
      listener: (value: string, decodeEntities: DecodeFn, getContext: ContextGetter) => void
    ): this;
    on(
      event: 'cdata',
      listener: (value: string, getContext: ContextGetter) => void
    ): this;
    on(
      event: 'error',
      listener: (err: Error | string, getContext: ContextGetter) => void
    ): this;
    on(
      event: 'warn',
      listener: (warning: string, getContext: ContextGetter) => void
    ): this;
    on(
      event: 'comment' | 'attention' | 'question',
      listener: (value: string, decodeEntities?: DecodeFn, getContext?: ContextGetter) => void
    ): this;
    parse(xml: string): Error | void;
    write(chunk: string): this;
    end(): Error | void;
  }

  export function decode(str: string): string;
}
