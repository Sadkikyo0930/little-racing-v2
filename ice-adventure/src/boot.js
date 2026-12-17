// A retry path also works when a module request on a mobile network times out.
addEventListener('DOMContentLoaded',()=>{
  setTimeout(()=>{
    if(document.body.dataset.started||document.querySelector('#notice').textContent)return
    const note=document.querySelector('#notice')
    note.hidden=false
    note.textContent='赛道还没准备好。'
    const button=document.createElement('button')
    button.textContent='重新加载'
    button.onclick=()=>location.reload()
    note.append(button)
  },24000)
})
