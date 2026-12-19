// Each group is a quarter note. A dash ties the last sixteenth, a dot
// leaves space. The melody can breathe independently of the drum grid.
export function phrase(harmony, lines) {
  const names = harmony.split(' ')
  if (lines.length !== names.length) throw Error('Chord count')
  return lines.map((line, j) => {
    const cells = line.replaceAll(' ', '')
    if (cells.length !== 16) throw Error('Incorrect bar length: ' + line)
    const events = []
    for (let i = 0; i < 16; i++) {
      const token = cells[i]
      if (token === '-') events.at(-1).length++
      else if (token !== '.') events.push({ pos:i, length:1, token })
    }
    return { chord: names[j], events }
  })
}
export function scale(tonic) {
  return Object.fromEntries([... 'abc123456789'].map((letter,i) =>
    [letter,tonic+[-5,-3,-1,0,2,4,5,7,9,11,12,14][i]]))
}
