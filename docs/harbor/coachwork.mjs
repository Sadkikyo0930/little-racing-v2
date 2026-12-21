// The GLBs use shared atlases. Mask by colour AND position in the chassis
// frame so the driver's skin, tiger's face, ears, stripes and tail stay intact.
const panels={
  'tiger-kart':`
    float side=smoothstep(.4,.48,x)*(1.-smoothstep(.42,.52,p.z));
    float cream=smoothstep(.28,.54,value)*(1.-smoothstep(.26,.54,chroma));
    float scarlet=smoothstep(.12,.37,c.r)*(1.-smoothstep(.065,.156,c.g/max(c.r,.001)));
    float skirt=1.-smoothstep(.275,.33,p.y);
    float spoiler=smoothstep(.98,1.055,p.y)*(1.-smoothstep(-.72,-.66,p.z));
    mask=max(side*cream,max(skirt,spoiler)*scarlet);
    // A double coach line follows the rising hip behind the front wheel.
    float line=p.y+.28*p.z;
    stripe=(band(line,.426,.013)+.72*band(line,.46,.005))*smoothstep(.73,.87,x);
  `,
  turtle:`
    float shell=1.-smoothstep(.32,.56,p.z);
    float flipper=smoothstep(.598,.68,x)*(1.-smoothstep(1.36,1.48,p.z));
    float jade=c.g-max(c.r,.955*c.b);
    mask=max(shell,flipper)*smoothstep(.016,.07,jade)*smoothstep(.075,.14,chroma);
    mask*=1.-smoothstep(1.29,1.37,p.y)*smoothstep(.33,.55,x);
    stripe=band(p.y-.04*p.z,.642,.016)*smoothstep(.67,.86,x);
  `,
  'monster-truck':`
    mask=smoothstep(.03,.24,c.r-c.b)*smoothstep(.046,.22,c.g);
    // Leave the roof lights, spare wheel badge and headlamps gold.
    mask*=1.-smoothstep(1.821,1.88,p.y)*smoothstep(-.38,-.24,p.z);
    mask*=1.-(1.-smoothstep(-1.18,-1.07,p.z))*(1.-smoothstep(.32,.5,x))*(1.-smoothstep(1.4,1.59,p.y));
    mask*=1.-smoothstep(1.4,1.48,p.z)*(1.-smoothstep(.802,.909,p.y));
    stripe=band(p.y-.48*p.z,1.02,.031)*smoothstep(.58,.8,x)*(1.-smoothstep(.39,.48,p.z));
  `,
  moto:`
    mask=smoothstep(.025,.26,c.r-max(c.g,c.b)*1.22);
    stripe=band(p.y-.29*p.z,.44,.013);
  `,
  frag_common:`
    mask=smoothstep(.025,.17,c.b-max(c.g*1.18,c.r*.98));
    stripe=band(x-.13*p.z,.56,.014)*smoothstep(.4,.73,p.z);
  `,
  frag_rare:`
    mask=smoothstep(.12,.55,luma)*(1.-smoothstep(.1,.33,chroma));
    mask*=smoothstep(.37,.44,p.y);
    stripe=band(p.y,.525,.015)*smoothstep(.61,.73,x);
  `,
  'birthday-star-6':`
    mask=smoothstep(.15,.54,luma)*(1.-smoothstep(.20,.51,chroma));
    mask*=1.-(1.-smoothstep(.38,.53,p.y))*smoothstep(1.38,1.57,p.z);
    stripe=band(x+.09*p.z,.56,.015)*smoothstep(.82,1.23,p.z);
  `
}

export function coat(id,mesh,paint,lining){
  const m=mesh.material
  if(!panels[id]||/wheel|tire|hero|handlebar/i.test(mesh.name)||/HeroA|charcoal|ae86_gold/.test(m.name))return
  // Captured before adding the rig to the world, independent of later steering.
  const frame=mesh.matrixWorld.clone()
  m.customProgramCacheKey=()=>'harbor/lacquer/2/'+id
  m.onBeforeCompile=shader=>{
    shader.uniforms.bodyTint=paint
    shader.uniforms.piping=lining
    shader.uniforms.coachFrame={value:frame}
    shader.vertexShader='uniform mat4 coachFrame; varying vec3 panelPos;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\npanelPos=(coachFrame*vec4(position,1.)).xyz;')
    shader.fragmentShader=`
      uniform vec4 bodyTint;
      uniform vec3 piping;
      varying vec3 panelPos;
      float band(float v,float mid,float w){
        return 1.-smoothstep(w*.56,w+.006,abs(v-mid));
      }
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      if(bodyTint.a>.5){
        vec3 c=diffuseColor.rgb, p=panelPos;
        float x=abs(p.x),value=max(c.r,max(c.g,c.b));
        float luma=dot(c,vec3(.22,.68,.1));
        float chroma=value-min(c.r,min(c.g,c.b));
        float mask=0., stripe=0.;
        ${panels[id]}
        // Keep the baked AO at seams and a cool highlight on the shoulders.
        vec3 coat=mix(bodyTint.rgb,piping,clamp(stripe,0.,1.)*.87);
        vec3 pigment=coat*(.17+.9*value)*(.82+.21*smoothstep(.2,1.25,p.y));
        pigment+=vec3(.042,.054,.069)*value*value;
        diffuseColor.rgb=mix(c,pigment,clamp(mask,0.,1.));
      }
    `)
  }
}
