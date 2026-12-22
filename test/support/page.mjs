// The smallest document the report script needs. It records text and attributes
// and refuses anything that would parse a string as markup.
import vm from 'node:vm';

class Element {
  constructor(tag) {
    Object.assign(this,{tag,children:[],parentElement:null,own:'',value:'',className:'',hidden:false,disabled:false,listeners:{}});
  }
  set innerHTML(v) {throw new Error('Markup written from script: '+v);}
  get textContent() {return this.own+this.children.map(c=>typeof c==='string'?c:c.textContent).join('');}
  set textContent(v) {this.own=String(v);this.children=[];}
  append(...items) {for (const i of items) {if (typeof i!=='string') i.parentElement=this;this.children.push(i);}}
  replaceChildren(...items) {this.own='';this.children=[];this.append(...items);}
  insertRow() {const e=new Element('tr');this.append(e);return e;}
  insertCell() {const e=new Element('td');this.append(e);return e;}
  addEventListener(kind,run) {this.listeners[kind]=run;}
  scrollIntoView() {}
  all(tag) {return this.children.flatMap(c=>typeof c==='string'?[]:[...(c.tag===tag?[c]:[]),...c.all(tag)]);}
}
export const decodeEntities=s=>s.replace(/&(lt|gt|quot|#39|amp);/g,(_,k)=>({lt:'<',gt:'>',quot:'"','#39':"'",amp:'&'})[k]);

export function openPage(html) {
  const elements=new Map([...html.matchAll(/<(\w+)[^>]*?\sid="([^"]+)"/g)].map(m=>[m[2],new Element(m[1])]));
  const inline=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
  const payload=html.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)?.[1];
  if (payload) elements.get('data').textContent=payload;
  const document={
    documentElement:{lang:html.match(/<html lang="(\w+)"/)?.[1]},
    getElementById:id=>{if (!elements.has(id)) throw new Error('No element '+id);return elements.get(id);},
    createElement:tag=>new Element(tag),
  };
  return {
    inline,payload,lang:document.documentElement.lang,$:document.getElementById,
    run() {for (const code of inline) vm.runInNewContext(code,{document});return this;},
    rows:()=>elements.get('items').children,
    choose(id,value) {elements.get(id).value=value;elements.get(id).listeners.input();return this;},
  };
}
