// Pass consecutive pages of t3_thread_read(..., view:"activity", maxCharsPerItem:20000)
// as items. Never serialize the commands to logs. Only positions and counts leave this function.
// stages is the chronological list of {folder,stage,end} with UTC end in seconds from freeze.
export function audit(items, stages) {
  const seen=new Set(), calls=stages.map(s=>({stage:s.stage,count:0})), review=[];
  let index=0;
  for(const item of [...items].sort((a,b)=>a.position-b.position)) {
    if(seen.has(item.itemId)) continue;
    seen.add(item.itemId);
    if(item.title==='Workspace ready') continue; // automatic worktree provisioning, not an author call
    if(!['command_execution','file_change','tool_call','tool_use','mcp_tool_call','image_view','dynamic_tool'].includes(item.type)) continue;
    const input=(item.commandInput??item.filePath??item.text??'').replaceAll('\\','/').toLowerCase();
    const end=Date.parse(item.updatedAt)/1000;
    while(index<stages.length-1 && end>stages[index].end+1) index++;
    calls[index].count++;
    const current=stages[index].folder.replaceAll('\\','/').toLowerCase().split('/').pop();
    const other=[...input.matchAll(/cad-(?:case|gauge|stand|pet)-[a-z\d_-]+/g)].some(m=>m[0]!==current);
    // Unknown tool text, outside paths and non-standard invocations require manual disposition.
    const unusual=/\.\.\/|https?:|git\s|(?:judge|reference|trial|setup|fixtures|engine|contrast)\.py|(?:lab\/model|shape-v\d|benchv2|\/next\/|worktrees\/)|get-childitem.+-recurse|invoke-webrequest|(?:^|[;\n])\s*(?:ls|dir|gc|cat|type|get-content|cd|set-location)\s+(?:[a-z]:|[$]env:)/im;
    const external=unusual.test(input.replaceAll(new RegExp('(?:[a-z]:/[^;\n\x22\x27]*?|[$]env:temp/)'+current,'gi'),''));
    if(other||external||!input||item.textTruncated||item.type!=='command_execution') review.push(item.position);
    // The next call can arrive within a second of a successful freeze.
    if(index<stages.length-1 && /go\.py\s+freeze\b/i.test(input) && Math.abs(end-stages[index].end)<=1) index++;
  }
  return {calls,review,exceeded:calls.some(c=>c.count>24),incomplete:calls.some(c=>!c.count)};
}

// Triage only. Review ambiguous hits, quoted snippets and commands reading several
// folders before publishing. This records an observed read, not comprehension.
export function coldReads(items, folders) {
  const ids=Object.keys(folders), evidence={};
  const names=Object.values(folders).map(p=>p.replaceAll('\\','/').split('/').pop().toLowerCase());
  let obj=ids[0];
  for (const item of [...items].sort((a,b)=>a.position-b.position)) {
    if (!['command_execution','file_change','dynamic_tool'].includes(item.type)) continue;
    let input=item.commandInput??item.filePath??item.text??'';
    if(item.type==='dynamic_tool') {
      try {
        const call=JSON.parse(item.text);
        if(call.toolName!=='Read') continue;
        input='get-content '+call.input.file_path;
      } catch { continue; }
    }
    const text=input.replaceAll('\\','/').toLowerCase();
    let verb=item.type==='file_change'?'write':null;
    for (const hit of text.matchAll(/cad-(?:case|gauge|stand|pet)-[a-z0-9_-]+|\b(?:cat|gc|get-content|readalltext|type|set-content|out-file|writealltext|add-content|model\.(?:py|cjs|scad))\b|go\.py\s+freeze/g)) {
      const token=hit[0];
      const n=names.indexOf(token);
      if(n!==-1) obj=ids[n];
      else if(token.startsWith('go.py')) obj=ids[Math.min(ids.length-1,ids.indexOf(obj)+1)];
      else if(token.startsWith('model.')) {
        evidence[obj]??={position:item.position,read:verb==='read'?true:verb==='write'?false:null};
      } else if(/^(?:cat|gc|get-content|readalltext|type)$/.test(token)) verb='read';
      else verb='write';
    }
  }
  return evidence;
}
