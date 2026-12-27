/** Server-sent events, read from the body of an answer as it arrives (the HTML standard, "Parsing an event stream"). */
export interface StreamMessage {
  /** The last id that the stream gave, with this message or before it. */
  readonly id: string | null;
  /** Null: an id alone, which moves the cursor and says nothing. */
  readonly name: string | null;
  readonly data: string;
}

/** Takes the text in pieces of any length, cut anywhere, and gives each message once it is whole. */
export function createStreamParser(message: (found: StreamMessage) => void) {
  let rest = '';
  let id: string | null = null;
  let idCame = false;
  let name = '';
  let data: string[] = [];

  function line(text: string): void {
    if (text === '') {
      if (data.length > 0) message({ id, name: name === '' ? 'message' : name, data: data.join('\n') });
      else if (idCame) message({ id, name: null, data: '' });
      name = '';
      data = [];
      idCame = false;
      return;
    }
    if (text.startsWith(':')) return;
    const at = text.indexOf(':');
    const field = at === -1 ? text : text.slice(0, at);
    const value = at === -1 ? '' : text.slice(at + 1).replace(/^ /, '');
    if (field === 'event') name = value;
    else if (field === 'data') data.push(value);
    else if (field === 'id') {
      id = value;
      idCame = true;
    }
  }

  return {
    push(text: string): void {
      rest += text;
      // A carriage return at the very end may be the first half of a line end.
      const whole = /\r$/.test(rest) ? rest.length - 1 : rest.length;
      const lines = rest.slice(0, whole).split(/\r\n|\r|\n/);
      rest = (lines.pop() ?? '') + rest.slice(whole);
      for (const one of lines) line(one);
    },
  };
}
