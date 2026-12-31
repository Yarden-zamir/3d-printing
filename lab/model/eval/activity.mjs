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
