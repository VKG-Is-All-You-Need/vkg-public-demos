import { at } from '../lib/city/time';
const text = (zh: string, en: string) => ({ zh, en });
export const cases = {
  er_congestion: {
    time: at(0, 18, 15),
    title: text('急救车超时与医院门口拥堵', 'ER delay and hospital gate congestion'),
    short: text('急救拥堵', 'ER delay'),
    subtitle: text('AMB-01 超时', 'Late ambulance'),
  },
  culvert_flooding: {
    time: at(1, 17),
    title: text('暴雨下穿涵洞积水', 'Storm underpass flooding'),
    short: text('涵洞积水', 'Flooding'),
    subtitle: text('暴雨低洼积水', 'Low underpass'),
  },
  sensor_anomaly: {
    time: at(5, 14),
    title: text('环境传感器读数异常', 'Environmental sensor anomaly'),
    short: text('传感器漂移', 'Sensor drift'),
    subtitle: text('E05 硬件误报', 'E05 fault'),
  },
  footfall_surge: {
    time: at(0, 8, 30),
    title: text('商户客流突增核验', 'Checking a café footfall spike'),
    short: text('客流突增', 'Footfall surge'),
    subtitle: text('S01 真实高峰', 'S01 morning rush'),
  },
};
export type CaseId = keyof typeof cases;
