(function(){function _(e){for(var t=1;t<arguments.length;t++){var r=arguments[t];for(var n in r)r.hasOwnProperty(n)&&(e[n]=r[n])}return e}function A(e,t){return Array(t+1).join(e)}function w(e){return e.replace(/^\n*/,"")}function x(e){for(var t=e.length;t>0&&e[t-1]===`
`;)t--;return e.substring(0,t)}function D(e){return x(w(e))}var V=["ADDRESS","ARTICLE","ASIDE","AUDIO","BLOCKQUOTE","BODY","CANVAS","CENTER","DD","DIR","DIV","DL","DT","FIELDSET","FIGCAPTION","FIGURE","FOOTER","FORM","FRAMESET","H1","H2","H3","H4","H5","H6","HEADER","HGROUP","HR","HTML","ISINDEX","LI","MAIN","MENU","NAV","NOFRAMES","NOSCRIPT","OL","OUTPUT","P","PRE","SECTION","TABLE","TBODY","TD","TFOOT","TH","THEAD","TR","UL"];function E(e){return T(e,V)}var O=["AREA","BASE","BR","COL","COMMAND","EMBED","HR","IMG","INPUT","KEYGEN","LINK","META","PARAM","SOURCE","TRACK","WBR"];function L(e){return T(e,O)}function W(e){return P(e,O)}var B=["A","TABLE","THEAD","TBODY","TFOOT","TH","TD","IFRAME","SCRIPT","AUDIO","VIDEO"];function U(e){return T(e,B)}function q(e){return P(e,B)}function T(e,t){return t.indexOf(e.nodeName)>=0}function P(e,t){return e.getElementsByTagName&&t.some(function(r){return e.getElementsByTagName(r).length})}var c={};c.paragraph={filter:"p",replacement:function(e){return`

`+e+`

`}};c.lineBreak={filter:"br",replacement:function(e,t,r){return r.br+`
`}};c.heading={filter:["h1","h2","h3","h4","h5","h6"],replacement:function(e,t,r){var n=Number(t.nodeName.charAt(1));if(r.headingStyle==="setext"&&n<3){var i=A(n===1?"=":"-",e.length);return`

`+e+`
`+i+`

`}else return`

`+A("#",n)+" "+e+`

`}};c.blockquote={filter:"blockquote",replacement:function(e){return e=D(e).replace(/^/gm,"> "),`

`+e+`

`}};c.list={filter:["ul","ol"],replacement:function(e,t){var r=t.parentNode;return r.nodeName==="LI"&&r.lastElementChild===t?`
`+e:`

`+e+`

`}};c.listItem={filter:"li",replacement:function(e,t,r){var n=r.bulletListMarker+"   ",i=t.parentNode;if(i.nodeName==="OL"){var a=i.getAttribute("start"),o=Array.prototype.indexOf.call(i.children,t);n=(a?Number(a)+o:o+1)+".  "}var s=/\n$/.test(e);return e=D(e)+(s?`
`:""),e=e.replace(/\n/gm,`
`+" ".repeat(n.length)),n+e+(t.nextSibling?`
`:"")}};c.indentedCodeBlock={filter:function(e,t){return t.codeBlockStyle==="indented"&&e.nodeName==="PRE"&&e.firstChild&&e.firstChild.nodeName==="CODE"},replacement:function(e,t,r){return`

    `+t.firstChild.textContent.replace(/\n/g,`
    `)+`

`}};c.fencedCodeBlock={filter:function(e,t){return t.codeBlockStyle==="fenced"&&e.nodeName==="PRE"&&e.firstChild&&e.firstChild.nodeName==="CODE"},replacement:function(e,t,r){for(var n=t.firstChild.getAttribute("class")||"",i=(n.match(/language-(\S+)/)||[null,""])[1],a=t.firstChild.textContent,o=r.fence.charAt(0),s=3,l=new RegExp("^"+o+"{3,}","gm"),f;f=l.exec(a);)f[0].length>=s&&(s=f[0].length+1);var u=A(o,s);return`

`+u+i+`
`+a.replace(/\n$/,"")+`
`+u+`

`}};c.horizontalRule={filter:"hr",replacement:function(e,t,r){return`

`+r.hr+`

`}};c.inlineLink={filter:function(e,t){return t.linkStyle==="inlined"&&e.nodeName==="A"&&e.getAttribute("href")},replacement:function(e,t){var r=t.getAttribute("href");r&&(r=r.replace(/([()])/g,"\\$1"));var n=m(t.getAttribute("title"));return n&&(n=' "'+n.replace(/"/g,'\\"')+'"'),"["+e+"]("+r+n+")"}};c.referenceLink={filter:function(e,t){return t.linkStyle==="referenced"&&e.nodeName==="A"&&e.getAttribute("href")},replacement:function(e,t,r){var n=t.getAttribute("href"),i=m(t.getAttribute("title"));i&&(i=' "'+i+'"');var a,o;switch(r.linkReferenceStyle){case"collapsed":a="["+e+"][]",o="["+e+"]: "+n+i;break;case"shortcut":a="["+e+"]",o="["+e+"]: "+n+i;break;default:var s=this.references.length+1;a="["+e+"]["+s+"]",o="["+s+"]: "+n+i}return this.references.push(o),a},references:[],append:function(e){var t="";return this.references.length&&(t=`

`+this.references.join(`
`)+`

`,this.references=[]),t}};c.emphasis={filter:["em","i"],replacement:function(e,t,r){return e.trim()?r.emDelimiter+e+r.emDelimiter:""}};c.strong={filter:["strong","b"],replacement:function(e,t,r){return e.trim()?r.strongDelimiter+e+r.strongDelimiter:""}};c.code={filter:function(e){var t=e.previousSibling||e.nextSibling,r=e.parentNode.nodeName==="PRE"&&!t;return e.nodeName==="CODE"&&!r},replacement:function(e){if(!e)return"";e=e.replace(/\r?\n|\r/g," ");for(var t=/^`|^ .*?[^ ].* $|`$/.test(e)?" ":"",r="`",n=e.match(/`+/gm)||[];n.indexOf(r)!==-1;)r=r+"`";return r+t+e+t+r}};c.image={filter:"img",replacement:function(e,t){var r=m(t.getAttribute("alt")),n=t.getAttribute("src")||"",i=m(t.getAttribute("title")),a=i?' "'+i+'"':"";return n?"!["+r+"]("+n+a+")":""}};function m(e){return e?e.replace(/(\n+\s*)+/g,`
`):""}function M(e){this.options=e,this._keep=[],this._remove=[],this.blankRule={replacement:e.blankReplacement},this.keepReplacement=e.keepReplacement,this.defaultRule={replacement:e.defaultReplacement},this.array=[];for(var t in e.rules)this.array.push(e.rules[t])}M.prototype={add:function(e,t){this.array.unshift(t)},keep:function(e){this._keep.unshift({filter:e,replacement:this.keepReplacement})},remove:function(e){this._remove.unshift({filter:e,replacement:function(){return""}})},forNode:function(e){if(e.isBlank)return this.blankRule;var t;return(t=v(this.array,e,this.options))||(t=v(this._keep,e,this.options))||(t=v(this._remove,e,this.options))?t:this.defaultRule},forEach:function(e){for(var t=0;t<this.array.length;t++)e(this.array[t],t)}};function v(e,t,r){for(var n=0;n<e.length;n++){var i=e[n];if(X(i,t,r))return i}}function X(e,t,r){var n=e.filter;if(typeof n=="string"){if(n===t.nodeName.toLowerCase())return!0}else if(Array.isArray(n)){if(n.indexOf(t.nodeName.toLowerCase())>-1)return!0}else if(typeof n=="function"){if(n.call(e,t,r))return!0}else throw new TypeError("`filter` needs to be a string, array, or function")}function j(e){var t=e.element,r=e.isBlock,n=e.isVoid,i=e.isPre||function(h){return h.nodeName==="PRE"};if(!(!t.firstChild||i(t))){for(var a=null,o=!1,s=null,l=b(s,t,i);l!==t;){if(l.nodeType===3||l.nodeType===4){var f=l.data.replace(/[ \r\n\t]+/g," ");if((!a||/ $/.test(a.data))&&!o&&f[0]===" "&&(f=f.substr(1)),!f){l=N(l);continue}l.data=f,a=l}else if(l.nodeType===1)r(l)||l.nodeName==="BR"?(a&&(a.data=a.data.replace(/ $/,"")),a=null,o=!1):n(l)||i(l)?(a=null,o=!0):a&&(o=!1);else{l=N(l);continue}var u=b(s,l,i);s=l,l=u}a&&(a.data=a.data.replace(/ $/,""),a.data||N(a))}}function N(e){var t=e.nextSibling||e.parentNode;return e.parentNode.removeChild(e),t}function b(e,t,r){return e&&e.parentNode===t||r(t)?t.nextSibling||t.parentNode:t.firstChild||t.nextSibling||t.parentNode}var k=typeof window<"u"?window:{};function G(){var e=k.DOMParser,t=!1;try{new e().parseFromString("","text/html")&&(t=!0)}catch{}return t}function K(){var e=function(){};return Y()?e.prototype.parseFromString=function(t){var r=new window.ActiveXObject("htmlfile");return r.designMode="on",r.open(),r.write(t),r.close(),r}:e.prototype.parseFromString=function(t){var r=document.implementation.createHTMLDocument("");return r.open(),r.write(t),r.close(),r},e}function Y(){var e=!1;try{document.implementation.createHTMLDocument("").open()}catch{k.ActiveXObject&&(e=!0)}return e}var z=G()?k.DOMParser:K();function Q(e,t){var r;if(typeof e=="string"){var n=J().parseFromString('<x-turndown id="turndown-root">'+e+"</x-turndown>","text/html");r=n.getElementById("turndown-root")}else r=e.cloneNode(!0);return j({element:r,isBlock:E,isVoid:L,isPre:t.preformattedCode?Z:null}),r}var y;function J(){return y=y||new z,y}function Z(e){return e.nodeName==="PRE"||e.nodeName==="CODE"}function ee(e,t){return e.isBlock=E(e),e.isCode=e.nodeName==="CODE"||e.parentNode.isCode,e.isBlank=te(e),e.flankingWhitespace=re(e,t),e}function te(e){return!L(e)&&!U(e)&&/^\s*$/i.test(e.textContent)&&!W(e)&&!q(e)}function re(e,t){if(e.isBlock||t.preformattedCode&&e.isCode)return{leading:"",trailing:""};var r=ne(e.textContent);return r.leadingAscii&&S("left",e,t)&&(r.leading=r.leadingNonAscii),r.trailingAscii&&S("right",e,t)&&(r.trailing=r.trailingNonAscii),{leading:r.leading,trailing:r.trailing}}function ne(e){var t=e.match(/^(([ \t\r\n]*)(\s*))(?:(?=\S)[\s\S]*\S)?((\s*?)([ \t\r\n]*))$/);return{leading:t[1],leadingAscii:t[2],leadingNonAscii:t[3],trailing:t[4],trailingNonAscii:t[5],trailingAscii:t[6]}}function S(e,t,r){var n,i,a;return e==="left"?(n=t.previousSibling,i=/ $/):(n=t.nextSibling,i=/^ /),n&&(n.nodeType===3?a=i.test(n.nodeValue):r.preformattedCode&&n.nodeName==="CODE"?a=!1:n.nodeType===1&&!E(n)&&(a=i.test(n.textContent))),a}var ie=Array.prototype.reduce,ae=[[/\\/g,"\\\\"],[/\*/g,"\\*"],[/^-/g,"\\-"],[/^\+ /g,"\\+ "],[/^(=+)/g,"\\$1"],[/^(#{1,6}) /g,"\\$1 "],[/`/g,"\\`"],[/^~~~/g,"\\~~~"],[/\[/g,"\\["],[/\]/g,"\\]"],[/^>/g,"\\>"],[/_/g,"\\_"],[/^(\d+)\. /g,"$1\\. "]];function p(e){if(!(this instanceof p))return new p(e);var t={rules:c,headingStyle:"setext",hr:"* * *",bulletListMarker:"*",codeBlockStyle:"indented",fence:"```",emDelimiter:"_",strongDelimiter:"**",linkStyle:"inlined",linkReferenceStyle:"full",br:"  ",preformattedCode:!1,blankReplacement:function(r,n){return n.isBlock?`

`:""},keepReplacement:function(r,n){return n.isBlock?`

`+n.outerHTML+`

`:n.outerHTML},defaultReplacement:function(r,n){return n.isBlock?`

`+r+`

`:r}};this.options=_({},t,e),this.rules=new M(this.options)}p.prototype={turndown:function(e){if(!ce(e))throw new TypeError(e+" is not a string, or an element/document/fragment node.");if(e==="")return"";var t=I.call(this,new Q(e,this.options));return le.call(this,t)},use:function(e){if(Array.isArray(e))for(var t=0;t<e.length;t++)this.use(e[t]);else if(typeof e=="function")e(this);else throw new TypeError("plugin must be a Function or an Array of Functions");return this},addRule:function(e,t){return this.rules.add(e,t),this},keep:function(e){return this.rules.keep(e),this},remove:function(e){return this.rules.remove(e),this},escape:function(e){return ae.reduce(function(t,r){return t.replace(r[0],r[1])},e)}};function I(e){var t=this;return ie.call(e.childNodes,function(r,n){n=new ee(n,t.options);var i="";return n.nodeType===3?i=n.isCode?n.nodeValue:t.escape(n.nodeValue):n.nodeType===1&&(i=oe.call(t,n)),H(r,i)},"")}function le(e){var t=this;return this.rules.forEach(function(r){typeof r.append=="function"&&(e=H(e,r.append(t.options)))}),e.replace(/^[\t\r\n]+/,"").replace(/[\t\r\n\s]+$/,"")}function oe(e){var t=this.rules.forNode(e),r=I.call(this,e),n=e.flankingWhitespace;return(n.leading||n.trailing)&&(r=r.trim()),n.leading+t.replacement(r,e,this.options)+n.trailing}function H(e,t){var r=x(e),n=w(t),i=Math.max(e.length-r.length,t.length-n.length),a=`

`.substring(0,i);return r+a+n}function ce(e){return e!=null&&(typeof e=="string"||e.nodeType&&(e.nodeType===1||e.nodeType===9||e.nodeType===11))}var R=/highlight-(?:text|source)-([a-z0-9]+)/;function se(e){e.addRule("highlightedCodeBlock",{filter:function(t){var r=t.firstChild;return t.nodeName==="DIV"&&R.test(t.className)&&r&&r.nodeName==="PRE"},replacement:function(t,r,n){var i=r.className||"",a=(i.match(R)||[null,""])[1];return`

`+n.fence+a+`
`+r.firstChild.textContent+`
`+n.fence+`

`}})}function ue(e){e.addRule("strikethrough",{filter:["del","s","strike"],replacement:function(t){return"~"+t+"~"}})}var fe=Array.prototype.indexOf,he=Array.prototype.every,d={};d.tableCell={filter:["th","td"],replacement:function(e,t){return F(e,t)}};d.tableRow={filter:"tr",replacement:function(e,t){var r="",n={left:":--",right:"--:",center:":-:"};if(C(t))for(var i=0;i<t.childNodes.length;i++){var a="---",o=(t.childNodes[i].getAttribute("align")||"").toLowerCase();o&&(a=n[o]||a),r+=F(a,t.childNodes[i])}return`
`+e+(r?`
`+r:"")}};d.table={filter:function(e){return e.nodeName==="TABLE"&&C(e.rows[0])},replacement:function(e){return e=e.replace(`

`,`
`),`

`+e+`

`}};d.tableSection={filter:["thead","tbody","tfoot"],replacement:function(e){return e}};function C(e){var t=e.parentNode;return t.nodeName==="THEAD"||t.firstChild===e&&(t.nodeName==="TABLE"||de(t))&&he.call(e.childNodes,function(r){return r.nodeName==="TH"})}function de(e){var t=e.previousSibling;return e.nodeName==="TBODY"&&(!t||t.nodeName==="THEAD"&&/^\s*$/i.test(t.textContent))}function F(e,t){var r=fe.call(t.parentNode.childNodes,t),n=" ";return r===0&&(n="| "),n+e+" |"}function me(e){e.keep(function(r){return r.nodeName==="TABLE"&&!C(r.rows[0])});for(var t in d)e.addRule(t,d[t])}function pe(e){e.addRule("taskListItems",{filter:function(t){return t.type==="checkbox"&&t.parentNode.nodeName==="LI"},replacement:function(t,r){return(r.checked?"[x]":"[ ]")+" "}})}function ge(e){e.use([se,ue,me,pe])}chrome.runtime.onMessage.addListener((e,t,r)=>{switch(e.type){case"EXTRACT_NAV_LINKS":r({links:ve()});break;case"EXTRACT_PAGE_CONTENT":try{const n=Ne();r({content:n,error:null})}catch(n){r({content:null,error:String(n)})}break}return!1});function ve(){const e=new Set;return document.querySelectorAll("nav").forEach(r=>{r.querySelectorAll("a[href]").forEach(i=>{const a=i.href;a&&!a.startsWith("javascript:")&&!a.startsWith("#")&&e.add(a)})}),Array.from(e)}function Ne(){const e=[".md-content__inner",".md-content",".vp-doc",".VPDoc",".theme-doc-markdown","main","article",'[role="main"]',".markdown-body",".content",".prose",".rst-content",".theme-default-content",".markdown-section"];let t=null;for(const u of e){const h=document.querySelector(u);if(h&&h.textContent&&h.textContent.trim().length>100){t=h;break}}t||(t=document.body);const r=t.cloneNode(!0);["header","footer","nav",'[role="navigation"]','[role="banner"]',".sidebar",".toc",".table-of-contents",".breadcrumb",".pagination","script","style","noscript","iframe",".ad",".advertisement","[data-ad]",'[aria-hidden="true"]'].forEach(u=>{r.querySelectorAll(u).forEach(h=>h.remove())});const i=document.querySelector("title"),a=r.querySelector("h1"),o=a?a.textContent?.trim():i?i.textContent?.trim():document.title,s=[];r.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach(u=>{const h=parseInt(u.tagName.substring(1),10),g=u.textContent?.trim()||"",$=u.id||ye(g);g&&s.push({level:h,text:g,id:$})});const l=new p({headingStyle:"atx",codeBlockStyle:"fenced",emDelimiter:"*"});l.use(ge),r.querySelectorAll("pre code").forEach(u=>{u.innerHTML=u.textContent||""});const f=l.turndown(r.innerHTML);return{url:window.location.href,title:o||"",description:document.querySelector('meta[name="description"]')?.getAttribute("content")||"",html:r.innerHTML,text:f,headings:s}}function ye(e){return e.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}
})()