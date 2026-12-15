import { city } from '../lib/geo/city';
import { termIn } from '../lib/geo/names';
import { pointInPolygon, type Point } from '../lib/geo/spatial';
import { dayPeople } from '../lib/city/mobility';
import { personById } from '../lib/city/people';
import { shopByBuilding } from '../lib/city/commerce';
import { stationExits } from '../lib/city/walk';

const families = '周 梁 李 吴 方 唐 胡 沈 罗 韩 许 何 杨 郑 徐 高 宋 苏 陆 蒋'.split(' ');
const familiesEn = 'Zhou Liang Li Wu Fang Tang Hu Shen Luo Han Xu He Yang Zheng Xu Gao Song Su Lu Jiang'.split(' ');
const given = '航 若溪 安然 子墨 思远 静怡 知夏 一帆 明轩 晓彤 星宇 依然 浩然 清越 雨桐 嘉宁 宁远 可欣 家齐 景文'.split(' ');
const givenEn = 'Hang Ruoxi Anran Zimo Siyuan Jingyi Zhixia Yifan Mingxuan Xiaotong Xingyu Yiran Haoran Qingyue Yutong Jianing Ningyuan Kexin Jiaqi Jingwen'.split(' ');

// Names are stable across days and locales. Occasional visitors retain a pass
// number, never an invented match to a resident with another itinerary.
export function identityRows() {
  return [...personById.values()].map(p => {
    const n = Number(p.id.slice(1));
    const index = p.id.startsWith('R') ? n - 1 : p.id.startsWith('W') ? n + 150 : Math.floor(n / 7) + 240;
    const named = p.kind === 'resident' || p.workplace || p.role || n % 7 === 0;
    const a = index % families.length, b = Math.floor(index / families.length) % given.length;
    const zh = p.name ?? (named ? families[a] + given[b] : null);
    const en = p.name ? termIn(p.name, 'en') : named ? familiesEn[a] + ' ' + givenEn[b] : null;
    let role = p.role ?? null;
    if (!role && p.companyId === 3) role = n % 2 ? '医生' : '护士';
    if (p.id.startsWith('W')) role = '门店值班员';
    return [p.id, zh, en, role, role ? termIn(role, 'en') : null];
  });
}

const stations = city.stations.map(s => ({ ...s, exits: stationExits(s) }));
const same = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
const stationAt = (p: Point) => stations.find(s => same(p, s.location) || s.exits.some(e => same(p, e)));

// Preserve the fractional seconds used by the 3D simulation. The hour window
// can then use exactly the same half-open interval as records.footfallCount.
export function visitRows(day: number) {
  const rows: (string | number | null)[][] = [];
  for (const [id, legs] of dayPeople(day).legs) {
    const add = (key: string, mode: string, start: number, end = start, shop?: number) => {
      if (end < start) return;
      rows.push([`V-${day + 1}-${String(rows.length + 1).padStart(5, '0')}`, day, id, key, mode, start, end, shop ?? null]);
    };
    for (const leg of legs) {
      const { mode, building, vehicle, start, end, path } = leg;
      if (building && end > start) {
        add('building:' + building, mode, start, end, shopByBuilding.get(building)?.id);
      } else if (vehicle && end > start) {
        add('vehicle:' + vehicle, mode, start, end);
        if (leg.stops) {
          add('stop:' + leg.stops[0], 'board', start - 5);
          add('stop:' + leg.stops[1], 'alight', end - 5);
        }
      } else if (mode === 'run' || mode === 'stroll' ||
        (mode === 'event' && path.length && pointInPolygon(path[0], city.parks[0].area))) {
        add('park:lakeside', mode, start, end);
      } else if (mode === 'metro') {
        path.forEach((p, i) => {
          const station = stationAt(p);
          if (station) add('station:' + station.id, i === 0 ? 'board' : i === path.length - 1 ? 'alight' : 'transfer',
            start + (end - start) * i / Math.max(1, path.length - 1));
        });
      }
    }
    // Visitors entering/leaving the simulated district via a station have
    // only the walking part of the journey in the district.
    const first = legs[0], last = legs.at(-1);
    if (first?.mode === 'walk' && first.path.length) {
      const station = stationAt(first.path[0]);
      if (station) add('station:' + station.id, 'alight', first.start);
    }
    if (last?.mode === 'walk' && last.path.length) {
      const station = stationAt(last.path.at(-1)!);
      if (station) add('station:' + station.id, 'board', last.end);
    }
  }
  return rows;
}
