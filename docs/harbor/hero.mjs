import * as T from '../ice/three.mjs'

// The original standing model is a single textured mesh. Give it a lightweight
// gait in model space, preserving the goggles, suit, proportions and UVs.
export function heroActor(model){
  const group=new T.Group(),step={value:0},bounce={value:0}
  group.name='Hero A · 步行'
  group.add(model)
  model.scale.multiplyScalar(1.78)
  model.traverse(o=>{
    if(!o.isMesh)return
    const m=o.material
    m.metalness=.04;m.roughness=.83
    m.onBeforeCompile=shader=>{
      shader.uniforms.stride=step
      shader.uniforms.lift=bounce
      shader.vertexShader='uniform float stride; uniform float lift;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float side=smoothstep(-.026,.026,position.x)*2.-1.;
        float leg=1.-smoothstep(.01,.365,position.y);
        float hand=smoothstep(.095,.149,abs(position.x)) * (1.-smoothstep(.374,.554,position.y));
        transformed.z+=side*stride*(leg*.146-hand*.107);
        transformed.y+=leg*max(0.,lift*side)*.079;
      `)
    }
  })
  return {group,pose(t,{pace=0,gait=0}={}){
    step.value=Math.sin(gait)*pace;bounce.value=Math.cos(gait)*pace
    model.position.y=.012+.018*Math.sin(t*3.21)+.062*Math.abs(step.value)
    model.rotation.set(pace*.089,step.value*.045,step.value*.044+.012*Math.sin(t*2.18))
  }}
}
