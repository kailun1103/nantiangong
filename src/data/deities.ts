import type { Deity, MainDeity } from './types'

/*
 * 注意：draft 欄位為一般性宗教介紹草稿，供宮方審閱，並非本宮確認之官方資訊。
 * 宮方確認後，請將內容移到 summary 欄位並刪除 draft。
 */

export const mainDeity: MainDeity = {
  id: 'wenheng',
  name: '文衡聖帝',
  statueCount: 5,
  ancestralTemple: '台南漚汪文衡殿',
  draft:
    '文衡聖帝為關聖帝君的尊號之一。關聖帝君即三國時代蜀漢名將關羽，以忠義著稱，是台灣民間廣泛奉祀的神明。',
}

export const companionDeities: Deity[] = [
  { id: 'qingshui', name: '清水祖師', draft: '相傳為宋代福建高僧，因祈雨濟世、造福鄉里而受人敬奉，是閩南與台灣常見的信仰。' },
  { id: 'dongyue', name: '東嶽大帝', draft: '泰山之神，民間信仰中掌理人間生死與幽冥之事，是歷史悠久的山岳信仰。' },
  { id: 'dizang', name: '地藏王菩薩', draft: '佛教大乘菩薩，以「地獄不空，誓不成佛」的大願為人熟知，民間常在超度亡者時祈求護佑。' },
  { id: 'sannai', name: '三奶夫人', draft: '以臨水夫人陳靖姑為首的三位女神，民間信仰中護佑婦女安產與孩童平安。' },
  { id: 'baogong', name: '包府千歲', draft: '即北宋名臣包拯，以清廉公正聞名，民間尊稱包公。' },
  { id: 'jigong', name: '濟公禪師', draft: '南宋僧人道濟，民間稱濟公活佛，以不拘形跡、濟助貧苦的形象深植人心。' },
  { id: 'kuixing', name: '魁星老爺', draft: '主掌文運的星君，學子在考試前常前來祈求。' },
  { id: 'zhuxi', name: '朱熹夫子', draft: '南宋理學家，集宋代理學之大成，所著《四書章句集注》對後世教育影響深遠。' },
  { id: 'confucius', name: '至聖先師', draft: '即孔子，儒家學說的創始者，被尊為萬世師表。' },
]

export const guardians: Deity[] = [
  { id: 'yinjiao', name: '陰郊元帥' },
  { id: 'heihu', name: '黑虎將軍' },
  { id: 'guanping', name: '關平將軍', draft: '相傳為關聖帝君之子，常侍立於關聖帝君身旁。' },
  { id: 'zhoucang', name: '周倉將軍', draft: '相傳為關聖帝君麾下部將，常侍立於關聖帝君身旁。' },
]
