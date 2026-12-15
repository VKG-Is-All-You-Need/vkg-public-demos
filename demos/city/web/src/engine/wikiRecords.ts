import type { PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import type { WikiFactRow, WikiLinkItem, WikiSelection } from './cityWiki';
import { city } from '../lib/geo/city';
import { termIn } from '../lib/geo/names';
import { companies } from '../lib/city/people';
import { shops } from '../lib/city/commerce';
import { vehicleById } from '../lib/city/vehicles';
import type { SourceId } from '../lib/city/sources';
import { dayOf, formatTime, startOfDay } from '../lib/city/time';

export interface WikiRecord {
  id: string;
  time: number;
  kind: string;
  link: WikiLinkItem;
}

export interface WikiLedger {
  type: 'visits' | 'access' | 'journey' | 'passages';
  rows: WikiRecord[];
}

type Identity = {
  id: string; name_zh: string | null; name_en: string | null;
  role_zh?: string | null; role_en?: string | null;
};
type Visit = Identity & {
  visit_id: string; sim_time: number; end_time: number; kind: string; venue_key: string;
};
type Summary = { today: number; recent: number; here: number };
type Title = { titleZh: string; titleEn: string; className: string };

export function link(targetKey: string, labelZh: string, labelEn: string, relationZh: string, relationEn: string): WikiLinkItem {
  return { targetKey, labelZh, labelEn, relationZh, relationEn };
}
const person = (p: Identity, zh: string, en: string) => link('person:' + p.id,
  p.name_zh ?? '访客 ' + p.id, p.name_en ?? 'Guest ' + p.id, zh, en);
const building = (id: number) => {
  const name = city.buildings.find(b => b.id === id)!.name;
  return link('building:' + id, name, termIn(name, 'en'), '所在建筑', 'Building');
};
const merchant = (s: typeof shops[number]) =>
  link('merchant:' + s.slug, s.name, termIn(s.name, 'en'), '商户', 'Merchant');
const counter = (id: string) => link('sensor:' + id, '客流计 ' + id, 'Footfall Counter ' + id, '客流计', 'Counter');
const company = (c: typeof companies[number]) =>
  link('company:' + c.slug, c.name, termIn(c.name, 'en'), '企业', 'Company');
export function vehicleLink(id: string) {
  const plate = vehicleById.get(id)!.plate;
  return link('vehicle:' + id, plate, termIn(plate, 'en'), '车辆', 'Vehicle');
}

function destination(key: string) {
  const [type, id] = key.split(':');
  if (type === 'building') return building(Number(id));
  if (type === 'vehicle') return vehicleLink(id);
  if (type === 'stop') return link(key, '公交站 ' + id, 'Bus stop ' + id, '刷卡', 'Tap');
  if (type === 'park') return link(key, '湖滨公园', 'Lakeside Park', '入园', 'Park visit');
  const station = city.stations.find(s => s.id === Number(id))!;
  return link(key, station.name, termIn(station.name, 'en'), '地铁站', 'Metro');
}

export async function appendWikiRecords(
  pg: PgRuntime, sel: WikiSelection, t: number, sources: ReadonlySet<SourceId>, detail: boolean,
  facts: WikiFactRow[], ledgers: WikiLedger[],
): Promise<Title | undefined> {
  const day = dayOf(t);
  const key = sel.type + ':' + sel.id;
  const shop = shops.find(s => sel.type === 'building' ? s.buildingId === sel.id :
    sel.type === 'merchant' ? s.slug === sel.id : sel.type === 'sensor' && s.sensor === sel.id);
  const employer = companies.find(c => sel.type === 'building' ? c.buildingId === sel.id :
    sel.type === 'company' && c.slug === sel.id);
  const row = (source: SourceId, labelZh: string, labelEn: string, valueZh: string, valueEn: string,
    links: WikiLinkItem[] = [], labelLink?: WikiLinkItem) => {
    facts.push({ source, connected: sources.has(source), labelZh, labelEn, valueZh, valueEn, links, labelLink });
  };
  const roster = (source: SourceId, zh: string, en: string, entries: Identity[], label?: WikiLinkItem) =>
    row(source, zh, en, entries.length + ' 人', String(entries.length),
      detail ? entries.map(p => person(p, zh, en)) : [], label);

  if (employer) {
    const { rows: [org] } = await pg.query<{name_zh: string; name_en: string; building_id: number}>(
      'SELECT * FROM hr.companies WHERE slug = $1', [employer.slug]);
    const { rows: staff } = await pg.query<Identity & { present: boolean }>(`
      SELECT p.*, EXISTS (SELECT 1 FROM hr.work_sessions w WHERE w.person_id = p.id
        AND w.company_id = e.company_id AND w.day_idx = $2 AND w.start_time <= $3 AND w.end_time > $3) present
      FROM hr.employment e JOIN community.people p ON p.id = e.person_id
      WHERE e.company_id = $1 ORDER BY p.id`, [employer.id, day, t]);
    const active = staff.filter(p => p.present);
    if (sel.type === 'company' && org.building_id) row('gis', '办公地点', 'Office', '', '', [building(org.building_id)]);
    const label = sel.type === 'building' ? company(employer) : undefined;
    row('hr', label ? '企业' : '出勤', label ? 'Company' : 'Attendance',
      `此刻在岗 ${active.length} 人`, `${active.length} on duty now`,
      detail ? active.map(p => person(p, '在岗', 'On duty')) : [], label);
    if (sel.type === 'company') {
      roster('hr', '员工', 'Staff', staff);
      if (detail && sources.has('hr')) {
        const { rows } = await pg.query<Identity & { event_id: string; sim_time: number; kind: string }>(`
          SELECT a.*, p.* FROM hr.access_events a JOIN community.people p ON p.id = a.person_id
          WHERE a.company_id = $1 AND a.day_idx = $2 AND a.sim_time <= $3 ORDER BY a.sim_time DESC, event_id`,
          [employer.id, day, t]);
        ledgers.push({ type: 'access', rows: rows.map(r => ({
          id: r.event_id, time: r.sim_time, kind: r.kind, link: person(r, '门禁', 'Badge'),
        })) });
      }
      return { titleZh: org.name_zh, titleEn: org.name_en, className: ':Company' };
    }
  }

  if (shop) {
    const { rows: [venue] } = await pg.query<{
      name_zh: string; name_en: string; category_zh: string; category_en: string;
      open_sec: number; close_sec: number; sensor_id: string; owner_id: string; staff_id: string;
    }>('SELECT * FROM commerce.shops WHERE slug = $1', [shop.slug]);
    const isCounter = sel.type === 'sensor';
    const isMerchant = sel.type === 'merchant';
    const hours = formatTime(venue.open_sec) + '–' + (venue.close_sec === 86400 ? '24:00' : formatTime(venue.close_sec));
    if (isCounter || isMerchant) row('gis', '所在建筑', 'Location', '', '', [building(shop.buildingId)]);
    const owners = detail && sources.has('commerce')
      ? (await pg.query<Identity>('SELECT * FROM community.people WHERE id = $1', [venue.owner_id])).rows
        .map(p => person(p, '店主', 'Owner')) : [];
    row('commerce', isMerchant ? '营业' : '商户', isMerchant ? 'Hours' : 'Merchant',
      isCounter ? '' : venue.category_zh + ' · ' + hours, isCounter ? '' : venue.category_en + ' · ' + hours,
      isCounter ? owners : [], isMerchant ? undefined : merchant(shop));
    if (!isCounter && owners.length) row('commerce', '店主', 'Owner', '', '', owners);
    const params = [venue.sensor_id, day, t, startOfDay(day)];
    const eventWindow = 'FROM iot.footfall_events f WHERE sensor_id = $1 AND day_idx = $2 AND sim_time < $3 AND sim_time >= $4';
    const { rows: [counts] } = await pg.query<Summary>(`
      SELECT count(*)::int today, count(*) FILTER (WHERE sim_time >= $3 - 3600)::int recent,
        count(*) FILTER (WHERE end_time > $3)::int here ${eventWindow}`, params);
    const entries = detail && sources.has('iot') ? (await pg.query<Visit>(`
      SELECT f.*, p.* FROM (SELECT * ${eventWindow}) f JOIN community.people p ON p.id = f.person_id
      ORDER BY sim_time DESC, visit_id`, params)).rows : [];
    const recent = entries.filter(e => e.name_zh && e.sim_time >= t - 3600).slice(0, 3);
    row('iot', isCounter ? '进店记录' : '', isCounter ? 'Entries' : '',
      `近1h ${counts.recent} 人次 · 今日累计 ${counts.today} 人次`,
      `${counts.recent} last hour · ${counts.today} today`, [], isCounter ? undefined : counter(venue.sensor_id));
    if (!isCounter) {
      const { rows: staff } = await pg.query<Identity>(`
        SELECT p.* FROM mobility.visits v JOIN community.people p ON v.person_id = p.id
        WHERE v.shop_id = $1 AND v.day_idx = $2 AND v.kind = 'work' AND v.sim_time <= $3 AND v.end_time > $3
        ORDER BY p.id`, [shop.id, day, t]);
      roster('commerce', '在店员工', 'Staff here', staff);
    }
    row('iot', '在店顾客', 'Customers here', counts.here + ' 人', String(counts.here),
      entries.filter(e => e.end_time > t).sort((a,b) => Number(!!b.name_zh) - Number(!!a.name_zh))
        .map(e => person(e, '在店', 'Here now')));
    if (recent.length) row('iot', '近期访客', 'Recent visitors', '', '', recent.map(r => person(r, '到访', 'Visitor')));
    if (detail && sources.has('iot')) ledgers.push({ type: 'visits', rows: entries.map(r => ({
      id: r.visit_id, time: r.sim_time, kind: 'shop', link: person(r, '今日到访', 'Visited today'),
    })) });
    if (isMerchant) {
      const { rows: [sales] } = await pg.query<{ orders: number; amount: number }>(`
        SELECT count(*)::int orders, coalesce(sum(amount),0)::int amount FROM commerce.member_purchases
        WHERE shop_id = $1 AND day_idx = $2 AND purchase_time <= $3`, [shop.id, day, t]);
      row('commerce', '会员消费', 'Member sales', `${sales.orders} 笔 · ¥${sales.amount}`, `${sales.orders} orders · ¥${sales.amount}`);
      return { titleZh: venue.name_zh, titleEn: venue.name_en, className: ':Merchant' };
    }
    if (isCounter) return { titleZh: '客流计 ' + sel.id, titleEn: 'Footfall Counter ' + sel.id, className: ':FootfallSensor' };
  }

  if (sel.type === 'person') {
    const { rows: [p] } = await pg.query<Identity & {home_building_id: number; company_id: number}>(`
      SELECT p.*, r.home_building_id, e.company_id FROM community.people p
      LEFT JOIN community.residents r ON p.id = r.id LEFT JOIN hr.employment e ON p.id = e.person_id WHERE p.id = $1`, [sel.id]);
    if (!p) throw new Error('Unknown person');
    if (!detail) return { titleZh: '个人信息已隐藏', titleEn: 'Private profile', className: ':Person' };
    const org = companies.find(c => c.id === p.company_id);
    if (p.role_zh) row('community', '职业', 'Role', p.role_zh, p.role_en!);
    if (org) row('hr', '工作单位', 'Employer', '', '', [company(org), ...(org.buildingId ? [building(org.buildingId)] : [])]);
    if (p.home_building_id) row('community', '住所', 'Home', '', '', [building(p.home_building_id)]);
    const managed = shops.filter(s => s.ownerId === p.id || s.staffId === p.id);
    if (managed.length) row('commerce', '经营或任职', 'Works at', '', '', managed.flatMap(s => [merchant(s), building(s.buildingId), counter(s.sensor)]));
    const { rows } = await pg.query<Visit & { shop_id: number }>(`
      SELECT * FROM mobility.visits WHERE person_id = $1 AND day_idx = $2 AND sim_time <= $3
      ORDER BY sim_time DESC, visit_id`, [p.id, day, t]);
    const current = rows.find(v => v.end_time > t);
    row('mobility', '此刻位置', 'Now', current ? '' : '途中或街区外', current ? '' : 'In transit or outside the district',
      current ? [destination(current.venue_key)] : []);
    const visits = new Set(rows.filter(r => r.shop_id && (r.kind === 'shop' || r.kind === 'event') && r.sim_time < t).map(r => r.shop_id));
    if (visits.size) row('iot', '今日进店', 'Check-ins', '', '', shops.filter(s => visits.has(s.id))
      .flatMap(s => [merchant(s), counter(s.sensor)]));
    const journey = sources.has('mobility') ? rows.map(v => ({
      id: v.visit_id, kind: v.kind, time: v.sim_time, link: destination(v.venue_key),
    })) : [];
    if (org && sources.has('hr')) {
      const { rows: events } = await pg.query<{event_id: string; kind: string; sim_time: number}>(`
        SELECT * FROM hr.access_events WHERE person_id = $1 AND day_idx = $2 AND sim_time <= $3`, [p.id, day, t]);
      for (const e of events) journey.push({ id: e.event_id, kind: e.kind, time: e.sim_time, link: company(org) });
    }
    ledgers.push({ type: 'journey', rows: journey.sort((a,b) => b.time - a.time) });
    return { titleZh: p.name_zh ?? '访客 ' + p.id, titleEn: p.name_en ?? 'Guest ' + p.id, className: ':Person' };
  }

  if (sel.type === 'building' && !shop) {
    const { rows } = await pg.query<Identity>(`
      SELECT p.* FROM community.residents r JOIN community.people p ON p.id = r.id
      WHERE home_building_id = $1 ORDER BY p.id`, [sel.id]);
    if (rows.length) roster('community', '登记住户', 'Residents', rows);
  }
  if (['vehicle','station','stop','park'].includes(sel.type) || (sel.type === 'building' && !shop && !employer)) {
    const vehicle = sel.type === 'vehicle';
    const passages = sel.type === 'station' || sel.type === 'stop' || sel.type === 'park';
    const { rows } = await pg.query<Visit>(`
      SELECT v.*, p.* FROM mobility.visits v JOIN community.people p ON p.id = v.person_id
      WHERE venue_key = $1 AND day_idx = $2 AND sim_time <= $3 AND ($4 OR end_time > $3)
      ORDER BY sim_time DESC, visit_id`, [key, day, t, passages]);
    const here = rows.filter(v => v.end_time > t && v.kind !== 'drive');
    if (vehicle) {
      const driver = rows.filter(v => v.kind === 'drive');
      if (driver.length) roster('mobility', '驾驶员', 'Driver', driver);
      roster('mobility', '车上乘客', 'Passengers', here);
    } else if (sel.type === 'building') {
      roster('mobility', '此刻楼内', 'Inside now', here);
    } else {
      const park = sel.type === 'park';
      if (park) roster('mobility', '此刻在园', 'In the park', here);
      const recent = rows.filter(r => r.name_zh).slice(0, 3);
      row('mobility', park ? '今日入园' : '今日通行', park ? 'Entries today' : 'Passages today',
        rows.length + ' 人次', String(rows.length), detail ? recent.map(r => person(r, '到访', 'Visitor')) : []);
      if (detail && sources.has('mobility')) ledgers.push({ type: 'passages', rows: rows.map(r => ({
        id: r.visit_id, time: r.sim_time, kind: r.kind, link: person(r, '通行', 'Passage'),
      })) });
    }
  }
}
