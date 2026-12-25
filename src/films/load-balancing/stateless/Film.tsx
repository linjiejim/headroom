import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, Client, Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, REQ, Server, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 无状态与水平扩展. One row of servers and one orange key: where the key is decides everything.
 *
 *   one server, then four; you log in on the first and leave your key there; the next click lands elsewhere: a stranger
 *   → forty people under the servers they belong to: one server dies, its ten go red; a fifth server joins and everybody
 *     is dealt again by number: i mod 4 against i mod 5, so exactly eight in ten change places (held)
 *   → the keys rise out of the servers into one store below; now servers come and go and nobody turns red
 *   → then the store goes, and all of them do.
 */

const PEOPLE = Array.from({ length: 40 }, (_, i) => i)
const xs4 = [20, 40, 60, 80]
const xs5 = [14, 32, 50, 68, 86]
const SY = 22

function Stage({ t, b, still }: StageProps) {
  const grown = xs4.map((_, i) => (i === 0 ? 1 : enter(t, b.add + 0.3 + i * 0.16, 0.35)))
  const spread = move(t, b.add - 0.2, 0.8, still)
  const five = move(t, b.grow + 0.8, 0.8, still) * (1 - move(t, b.move - 0.4, 0.8, still))
  const again = t > b.any - 0.2
  const extra = again ? move(t, b.any - 0.1, 0.6, still) : five
  const x = (i: number) => lerp(lerp(50, xs4[Math.min(3, i)], i === 0 ? spread : 1), xs5[i], extra)
  const downOld = enter(t, b.alldown - 0.9, 0.3) * (1 - enter(t, b.grow - 0.2, 0.3))
  const downNew = again ? enter(t, b.any + 0.9, 0.3) : 0
  const crowd = enter(t, b.stick - 0.1, 0.5)
  const lifted = move(t, b.lift - 0.2, 1.2, still)
  const storeO = enter(t, b.lift - 0.4, 0.5)
  const storeDead = enter(t, b.allout - 0.9, 0.3)
  const dealt = move(t, b.eighty - 0.3, 1.1, still) * (1 - move(t, b.move - 0.4, 0.8, still))
  // clicks: the login on the first, then second, third, fourth
  const clicks: [number, number][] = [[b.login - 0.7, 0], [b.where - 0.7, 1], [b.miss + 0.3, 1], [b.miss + 0.9, 2], [b.miss + 1.5, 3]]
  const keyAt = enter(t, b.login, 0.3)
  const person = (i: number): [number, number, boolean] => {
    const a = i % 4
    const z = i % 5
    const col = (k: number, n: number): [number, number] => [x(k) - 4.5 + (n % 4) * 3, 34 + Math.floor(n / 4) * 3]
    const p = col(a, Math.floor(i / 4))
    const q = col(z, Math.floor(i / 5))
    const moved = a !== z
    const red = (downOld > 0.5 && a === 0) || (dealt > 0.6 && moved) || storeDead > 0.5
    return [lerp(p[0], q[0], dealt), lerp(p[1], q[1], dealt), red]
  }
  const early = 1 - enter(t, b.stick - 0.2, 0.4)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={early * enter(t, 0.4)}>
            {xs4.map((_, i) => <path key={i} d={`M50 9.4L${x(i)} ${SY - 4}`} stroke={FAINT} strokeWidth={0.22} opacity={grown[i]} />)}
            {t < b.add && [0, 1, 2, 3, 4, 5].map((i) => <Packet key={i} p={((t * 0.9 + i / 6) % 1) + 0.001} from={[50, 9.4]} to={[50, SY - 4]} />)}
            {clicks.map(([at, i], k) => <Packet key={k} p={move(t, at, 0.7, still)} from={[50, 9.4]} to={[x(i), SY - 4]} color={k ? ERR : LAT} r={1.2} />)}
          </g>
          {storeO > 0 && [0, 1, 2, 3, 4].map((i) => (i < 4 || extra > 0.5) && <path key={i} d={`M${x(i)} ${SY + 4}L50 47`} stroke={FAINT} strokeWidth={0.22} opacity={storeO * (i === 1 && downNew ? 0.2 : 1)} />)}
        </Svg>
        <Client x={50} y={6.6} label="你" w={9} o={early * enter(t, 0.3)} />
        {[0, 1, 2, 3, 4].map((i) => (
          <Server key={i} x={x(i)} y={SY} w={13} label={`机器 ${i + 1}`} dead={i === 0 ? downOld : i === 1 ? downNew : 0} color={i === 0 && t > b.busy - 0.2 && t < b.add + 0.4 ? ERR : undefined} o={i === 4 ? extra : i === 0 ? enter(t, 0.3) : grown[i]} />
        ))}
        <Svg>
          {/* the key: with the first server, then with everyone's in the store */}
          <g opacity={keyAt * early}>
            <circle cx={x(0) - 2.4} cy={SY + 7} r={1.3} fill={PAPER} stroke={LAT} strokeWidth={0.6} />
            <path d={`M${x(0) - 1.1} ${SY + 7}h3.4v1.2m-1.3 -1.2v0.9`} stroke={LAT} strokeWidth={0.6} fill="none" />
          </g>
          {/* forty people */}
          <g opacity={crowd}>
            {PEOPLE.map((i) => {
              const [px, py, red] = person(i)
              return <circle key={i} cx={px} cy={lerp(py, py - 2, lifted)} r={1} fill={red ? ERR : REQ} stroke="none" />
            })}
            {lifted > 0 && lifted < 1 && PEOPLE.map((i) => <circle key={i} cx={lerp(person(i)[0], 50 + ((i % 8) - 3.5) * 1.4, lifted)} cy={lerp(person(i)[1], 49, lifted)} r={0.6} fill={LAT} stroke="none" />)}
          </g>
        </Svg>
        <Database x={50} y={49.6} w={18} h={10} label={storeDead > 0.5 ? "挂了" : "登录信息"} color={storeDead > 0.5 ? ERR : LAT} dead={0} o={storeO} />
        <T x={x(0)} y={SY + 11} size={2.4} color={LAT} o={keyAt * early}>
          你的登录信息
        </T>
        <T x={x(1)} y={SY + 7.6} size={3.4} weight={600} color={ERR} o={during(t, b.unknown - 0.1, b.miss)} scale={land(t, b.unknown, still)}>
          你是谁？
        </T>
        <Big x={50} y={44} t={t} at={b.three} until={b.stick - 0.1} still={still} color={ERR} size={4.6}>
          <M>4</M> 次里 <M>3</M> 次掉线
        </Big>
        <T x={50} y={8} size={3.4} weight={600} o={during(t, b.back - 0.1, b.alldown - 0.2)}>
          每个人都有固定的一台
        </T>
        <Big x={50} y={8} t={t} at={b.alldown} until={b.grow - 0.1} still={still} color={ERR} size={4}>
          四分之一的人掉线
        </Big>
        <Big x={50} y={8} t={t} at={b.eighty} until={b.move - 0.3} still={still} color={ERR} size={5}>
          <M>80%</M> 的人换了机器
        </Big>
        <Big x={50} y={8} t={t} at={b.any} until={b.still} still={still} color={GOOD} size={4.4}>
          加一台，坏一台，没人掉线
        </Big>
        <Big x={50} y={8} t={t} at={b.allout} still={still} color={ERR} size={4.4}>
          所有人一起掉线
        </Big>
        <T x={61} y={50} size={2.6} anchor="start" color={MUTED} o={enter(t, b.store - 0.1)}>
          哪台都能来查
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        先看坏掉一台，再换成加一台
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "无状态与水平扩展", audio, timing, poster: 31, Stage }

export default function StatelessFilm() {
  return <FilmPlayer film={film} />
}
