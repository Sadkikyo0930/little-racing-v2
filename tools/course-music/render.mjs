// Run from the repository root. Build-time only, Node and FFmpeg with
// libmp3lame. Example: node tools/course-music/render.mjs ./music-preview
import { spawnSync } from 'node:child_process'
import { mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { rate } from './studio.mjs'
import { express, renderExpress } from './express.mjs'
import { bay, renderBay } from './bay.mjs'

const output = resolve(process.argv[2] || 'music-preview')
const ffmpeg = process.env.FFMPEG || 'ffmpeg'
mkdirSync(output, {recursive:true})
const songs = [[express, renderExpress, 'skyline', 2], [bay, renderBay, 'crab', 3]]
for (const [score, render, short, number] of songs) {
  const file = resolve(output, 'music-' + score.name + '-' + short + '.mp3')
  if (existsSync(file)) throw Error('Choose an empty output folder: ' + file)
  const pcm = render()
  if (pcm.length !== 2 * Math.round(rate * score.bars * 240 / score.bpm) ||
      !pcm.every(x => Number.isFinite(x) && Math.abs(x) < 1))
    throw Error('Invalid samples: ' + score.name)
  const result = spawnSync(ffmpeg, [
    '-hide_banner','-loglevel','error','-n',
    '-f','f32le','-ar',String(rate),'-ac','2','-i','pipe:0',
    '-map_metadata','-1','-metadata','title='+score.title,
    '-metadata','album=小小赛车 V2','-metadata','track='+number+'/4',
    '-id3v2_version','3','-c:a','libmp3lame','-b:a','112k','-write_xing','1',file
  ], { input:Buffer.from(pcm.buffer), windowsHide:true })
  if (result.error) throw result.error
  if (result.status) throw Error(result.stderr.toString())
  console.log(score.title, (pcm.length / (2 * rate)).toFixed(3) + 's', file)
}
