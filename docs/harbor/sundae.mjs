import {place,roadDistance} from './island.mjs'

// Customers really are the friends in the player's town. Positions stay
// stable for the duration of a round because rides and missions are exclusive.
export const flavors=[
  {name:'草莓',base:'#fa648c',shade:'#c62c65',symbol:'heart'},
  {name:'芒果',base:'#ffbc25',shade:'#e77715',symbol:'star'},
  {name:'薄荷',base:'#21c9ad',shade:'#03879e',symbol:'snow'},
  {name:'葡萄',base:'#9a7bea',shade:'#6842b9',symbol:'gem'}
]
export function orders(s){
  const round=s.book.sundae?.rounds||0
  const customers=s.positions.map((pos,who)=>({pos,who})).filter(c=>c.pos!==1)
  const stalls=[]
  let prev=1
  for(let phase=0;phase<3;phase++){
    const ranked=customers.map(c=>({...c,dist:roadDistance(prev,c.pos)})).sort((a,b)=>a.dist-b.dist)
    // The first route stays close to the bakery. Later routes rotate among
    // the islands, then pick the nearest remaining customer for the last leg.
    const sample=phase<2&&round?((round*5+phase*3)%ranked.length):0
    const {pos,who}=ranked[sample]
    customers.splice(customers.findIndex(c=>c.who===who),1)
    const a=(round*3+who+phase)%4,b=(a+1+(round+phase)%3)%4
    const scoops=phase===0?[a,b]:[a,b,phase===1?(b+1)%4:a]
    stalls.push({who,stop:place(pos),scoops})
    prev=pos
  }
  return stalls
}
