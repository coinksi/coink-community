export const fields = ['price','open','high','low','change','volume','range','funding','basis'] as const;
export type Field = typeof fields[number];
export type Values = Partial<Record<Field,number>>;
type Evaluate = (values:Values) => number | undefined;

// A numeric expression over one exchange snapshot. No JS evaluation, arbitrary
// property access or implicit zero for missing data. Percent fields are points.
export function formula(input:string): Evaluate {
  if (!input.trim() || input.length>160) throw Error('length');
  const tokens=input.toLowerCase().match(/[a-z]+|(?:\d+\.?\d*|\.\d+)|\S/g)!;
  let pos=0;
  const take=(token:string) => tokens[pos]===token && (++pos>0);
  const expect=(token:string) => { if(!take(token))throw Error('syntax'); };
  const finite=(value:number)=>Number.isFinite(value)?value:undefined;
  function atom():Evaluate {
    if (take('-')) {
      const next=atom();
      return values=>{const value=next(values);return value===undefined?undefined:-value;};
    }
    if (take('(')) { const inner=expression();expect(')');return inner; }
    const token=tokens[pos++];
    if (token==='abs'||token==='max'||token==='min') {
      expect('(');
      const a=expression();
      if(token==='abs') {
        expect(')');
        return values=>{const value=a(values);return value===undefined?undefined:Math.abs(value);};
      }
      expect(',');const b=expression();expect(')');
      return values=>{
        const x=a(values),y=b(values);
        if(x===undefined||y===undefined)return;
        return token==='max'?Math.max(x,y):Math.min(x,y);
      };
    }
    if(fields.includes(token as Field))return values=>finite(values[token as Field]??NaN);
    const number=Number(token);
    if(!Number.isFinite(number))throw Error('field');
    return ()=>number;
  }
  function expression(priority=0):Evaluate {
    let left=atom();
    while(pos<tokens.length){
      const op=tokens[pos];
      const weight=op==='+'||op==='-'?1:op==='*'||op==='/'?2:0;
      if(weight<=priority)break;
      pos++;
      const right=expression(weight), previous=left;
      left=values=>{
        const a=previous(values),b=right(values);
        if(a===undefined||b===undefined)return;
        return finite(op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:a/b);
      };
    }
    return left;
  }
  const evaluate=expression();
  if(pos!==tokens.length)throw Error('syntax');
  return evaluate;
}
