// Original instrument patches. t is seconds, z is seeded white noise.
// No recorded samples or third-party sound banks.
const { sin, exp, min, max, PI, tanh } = Math
const tau = 2 * PI
const note = (lengthSec, at) => ({lengthSec, at})
const gate = (t, d, attack, release) => min(1, t / attack) * exp(-max(0, t - d) * 6 / release)
const bend = (t,speed) => 1 - exp(-t * speed)

export const voices = {
  // Rounded, double-tracked lead with a short scoop and delayed vibrato.
  comet(hz, d, v) {
    const w = tau * hz
    return note(d + .124, (t,z) => {
      const p = w * (t - (v ? .0024 : .00038) * bend(t,43)) + .142 * sin(33*t) * min(1,t*4)
      const x = p + .006 * sin(2*p)
      const b = .42 + .46 * exp(-8*t)
      const y = p*1.004 + .14, u = p*.996 - .24
      const center = .47*sin(x) + .18*sin(y) + .17*sin(u)
      const brass = .23*sin(2*x) + .145*sin(3*y) + .105*sin(4*u) +
        .094*sin(5*x) + .049*sin(6*y) + .055*sin(7*u) + .037*sin(9*x)
      return gate(t,d,.009,.124) * (.83 + .17*exp(-10*t)) *
        (center + b*brass + .017*z*exp(-70*t))
    })
  },
  // Layered poly keys, for clipped chord stabs and longer pads.
  poly(hz,d,v) {
    const w = tau * hz
    return note(d+.19,t => {
      const x = w*t, y = x*1.005 + .29, b = x*.994 + .09*sin(t*11)
      const bite = (v ? .31 : .55) + .55*exp(-t*17)
      return gate(t,d,v ? .067 : .006,.19) * (.7+.3*exp(-4*t)) *
        (.27*sin(x)+.24*sin(b)+.23*sin(y)+bite*(.21*sin(2*x)+.15*sin(3*b)+
        .095*sin(4*y)+.08*sin(5*x)+.052*sin(7*b)+.056*sin(8*y)+.04*sin(11*x)))
    })
  },
  spark(hz,d) {
    const w = tau * hz
    return note(d+.27,t => {
      const x = w*t
      return gate(t,d,.003,.27) * exp(-t*5.7) *
        (.66*sin(x+1.25*exp(-t*16)*sin(2*x)) + .22*sin(2.004*x) + .105*sin(3.008*x))
    })
  },
  turbo(hz,d,v) {
    const w = tau*hz
    return note(d+.061,(t,z) => {
      const x = w*(t+.00084*bend(t,114)), bite = exp(-t*19)
      const y = .66*sin(x)+.32*sin(x*2)+.206*sin(3*x)+.11*sin(x*4)+.118*sin(5*x)
      const edge = (.23*sin(6*x)+.16*sin(8*x)+.139*sin(11*x)+.09*sin(13*x)+
        .073*sin(16*x))*(bite*(v ? 1.13 : .66)+.136)
      return gate(t,d,.003,.061)*(.78+.22*bite)*(.86*tanh(1.46*(y+edge))+.044*z*exp(-t*119))
    })
  },

  // Each pan strike excites a tuned centre, an octave, a twelfth and
  // two shorter, slightly inharmonic skirt modes.
  pan(hz,d,v) {
    const w = tau*hz
    return note(d+.47,(t,z) => {
      const x = w*(t+.00031*bend(t,48)), y = w*t
      const body = .58*sin(x+.29*exp(-12*t)*sin(2*x)) + .16*sin(y*1.003+.4)
      const ring = .316*sin(2.009*x)*exp(-3.2*t) + .155*sin(3.006*y)*exp(-6.5*t) +
        .123*sin(4.137*y)*exp(-16*t) + .071*sin(5.61*x)*exp(-30*t)
      const stick = .184*exp(-t*82)*(z+.5*sin(7.14*x))
      return gate(t,d,.003,.47) * exp(-t*2.95) * (body + (v ? 1.18 : .9)*ring + stick)
    })
  },
  wood(hz,d) {
    const w = tau*hz
    return note(d+.29,(t,z) => {
      const x = w*t
      return gate(t,d,.0026,.29)*(.79*sin(x)*exp(-4.6*t)+.235*sin(x*4.025)*exp(-20*t)+
        (.12*sin(9.37*x)+z*.139)*exp(-t*74)+.083*sin(3.02*x)*exp(-15*t))
    })
  },
  whistle(hz,d,v) {
    const w = tau*hz
    let last = 0
    return note(d+.15,(t,z) => {
      const x = w*(t-(v ? .0049 : .0011)*bend(t,29))+.2*sin(t*32)*min(t*5,1)
      last += .22*(z-last)
      return gate(t,d,.036,.145)*(.88+.1*sin(35*t)) *
        (.83*sin(x)+.077*sin(2*x)+.02*sin(3.005*x)+last*(.09+.17*exp(-t*19)))
    })
  },
  // Muted strums use six independent partial envelopes and fret noise.
  nylon(hz,d,v) {
    const w = tau*hz
    let pick = 0
    return note(d+.105,(t,z) => {
      const x = w*(t+.00017*bend(t,50)), edge = exp(-t*9)
      pick += .42*(z-pick)
      const a = .47*sin(x)+.306*sin(2.001*x)+.153*sin(3.002*x)
      const b = .113*sin(4.001*x)+.096*sin(5.01*x)+.082*sin(7.009*x)+.065*sin(9.027*x)
      return gate(t,d,.002,.105)*exp(-3.62*t) *
        (a+b*edge+(.17*pick+.095*z)*exp(-t*64)*(v ? 1.25 : .84))
    })
  },
  round(hz,d) {
    const w = tau*hz
    return note(d+.13,(t,z) => {
      const x = w*(t+.00061*bend(t,59))
      return gate(t,d,.007,.13)*exp(-t*1.79) *
        (.76*sin(x)+.37*sin(x*2.002)+.19*sin(2.997*x)+
        (.14*sin(5.03*x)+.065*sin(8.01*x))*exp(-t*9)+.08*z*exp(-106*t))
    })
  },
  reed(hz,d) {
    const w = tau*hz
    return note(d+.13,t => {
      const x = w*(t-.00062*bend(t,40))+.115*sin(t*34)
      return gate(t,d,.021,.13)*(.84+.16*exp(-6*t)) *
        (.5*sin(x)+.24*sin(x*1.006)+.184*sin(2*x)+.128*sin(3*x)+.07*sin(4.019*x)+.045*sin(5*x))
    })
  },

  kick(hz,d,v) {
    // v = a shorter, wooden kick for the beach
    return note(.46,(t,z) => {
      const x = tau*((v?62:52)*t+(v?1.45:2.18)*bend(t,43)+.44*bend(t,281))
      return (.95*tanh(1.55*sin(x))+.099*sin(x*2))*exp(-(v?13:10.3)*t)+
        (.18*z+.38*sin(tau*1132*t))*exp(-t*277)
    })
  },
  snare(hz,d,v) {
    let top = 0, box = 0
    return note(.37,(t,z) => {
      const x = tau*(178*t+.27*bend(t,90))
      top += .73*(z-top); box += .15*(top-box)
      const snap = exp(-t*26)+.56*exp(-Math.abs(t-.012)*450)+.29*exp(-Math.abs(t-.023)*320)
      return (.55*sin(x)+.245*sin(1.893*x))*exp(-t*27) +
        (.82*(top-box)+.23*z)*snap*(v?.72:1)+.24*z*exp(-t*10)
    })
  },
  rim(hz,d,v) {
    return note(.164,(t,z) => {
      const x = tau*t*(v?456:392)
      return (.51*sin(x)+.42*sin(x*1.67)+.29*sin(x*3.03))*exp(-t*51)+
        (.29*z+.32*sin(x*5.02))*exp(-t*160)
    })
  },
  skin(hz,d,v) {
    let edge = 0
    return note(.5,(t,z) => {
      edge += .27*(z-edge)
      const x = tau*(hz*t+.398*bend(t,67))
      return (.718*sin(x)+.307*sin(1.516*x)*exp(-t*14)+.116*sin(2.078*x)) *
        exp(-(v?28:11)*t) + (.19*z+.49*edge)*exp(-t*105)
    })
  },
  metal(hz,d,v) {
    let dull = 0, last = 0
    return note(v===2?1.48:v?.42:.122,(t,z) => {
      dull += .67*(z-dull)
      const white = z-dull+.19*(z-last)
      last=z
      const x = tau*t
      const sheen = sin(x*5731)*sin(x*7271)+sin(x*9117)*sin(x*3536)+.5*sin(x*8461)
      const amp = v===2 ? .31*exp(-t*19)+.76*exp(-t*3.56) : exp(-(v?15:61)*t)
      return (white*1.2 + sheen*.084)*amp
    })
  },
  sand(hz,d,v) {
    let smooth = 0, mid = 0
    return note(.162,(t,z) => {
      smooth += .74*(z-smooth); mid += .37*(smooth-mid)
      return (.54*(z-mid)+.48*(smooth-mid)) * min(1,t/(v?.008:.024)) * exp(-t*(v?33:26))
    })
  },
  rush(hz,d,v) {
    let low = 0, high = 0, body = 0
    return note(d,(t,z) => {
      const x=t/d, lift=v?x:1-x
      low += (.038+.19*lift*lift)*(z-low)
      high += .032*(low-high); body += .41*(low-body)
      return (body-high)*sin(PI*x)**1.39
    })
  }
}
