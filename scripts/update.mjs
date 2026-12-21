// 每天从锦鲤岗位开放接口拉校招、实习在招岗位，生成 README.md 和 jobs.json。
// 总仓库、34 个方向的 52 个分方向仓库与专题仓库共用这份脚本，各仓库的 config.json 决定生成哪一份：
//   总仓库 {}；分方向仓库 {"direction":"Product-Manager","type":"Internship"}；专题仓库 {"special":"SOE"}。
// 只用 Node 自带模块。密钥从环境变量 JINLI_API_KEY 读，放在仓库 Actions secrets 里。
import { readFile, writeFile } from 'node:fs/promises';

const API = process.env.JINLI_API_BASE || 'https://api.jinliqiuzhi.com/v1';
const KEY = process.env.JINLI_API_KEY;
const SITE = 'https://jinliqiuzhi.com';
const ORG = 'https://github.com/jinliqiuzhi';
const ASSETS = 'https://raw.githubusercontent.com/jinliqiuzhi/2027-Jobs/main/assets';
const PAGE_SIZE = 100; // 开放接口单页上限
const MAX_PER_COMPANY = 5; // 同一公司最多 5 条，避免一家批量发布的公司占满清单（12-16 首跑时一家占了几十条）

// 分方向仓库覆盖岗位库全部有量一级/二级职类（2026-12-18 郭俊枫定：迁入 jinliqiuzhi 组织并补齐岗位库完整职类）。
// 统一门槛：近 30 天开放岗位 ≥ 50 条建仓（不足 50 条的农林牧渔、旅游、高管等由总表 2027-Jobs 兜底覆盖）。
// paths 是开放接口的 category_paths（「一级>二级」或「一级」，多个取并集）；
// 网站有独立方向页的写 site（链到 /jobs/directions/<campus|intern>/<site>.html），
// 有行业专题页的写 sitePath（链到 /jobs/industries/<slug>.html），
// 其余写 hallParams（直达官网岗位大厅带对应职类筛选条件，同时保留公开招录总页兜底）。
const DIRECTIONS = [
  // 首批 16 个方向（27 仓，均有独立方向页）
  { slug: 'Software-Engineer', name: '软件开发', paths: ['技术>后端开发', '技术>前端/移动开发'], site: 'backend' },
  { slug: 'AI', name: '人工智能', paths: ['技术>人工智能'], site: 'ai' },
  { slug: 'Data', name: '数据', paths: ['技术>数据'], site: 'data' },
  { slug: 'QA', name: '测试', paths: ['技术>测试'], site: 'qa' },
  { slug: 'DevOps', name: '运维技术支持', paths: ['技术>运维/技术支持'], site: 'devops' },
  { slug: 'Hardware', name: '电子硬件', paths: ['技术>电子/硬件开发'], site: 'hardware' },
  { slug: 'Product-Manager', name: '产品经理', paths: ['产品>产品经理'], site: 'product' },
  { slug: 'Operations', name: '运营客服', paths: ['客服/运营>运营', '客服/运营>客服'], site: 'operations', note: '含新媒体运营、电商运营、直播运营、客服等岗位' },
  { slug: 'Marketing', name: '市场营销', paths: ['市场/公关/广告'], site: 'marketing', note: '含市场营销、品牌公关、推广投放与市场调研等岗位' },
  { slug: 'Accounting', name: '财务', paths: ['人力/财务/行政>财务'], site: 'finance' },
  { slug: 'Sales', name: '销售', paths: ['销售'], site: 'sales' },
  { slug: 'Securities', name: '证券基金期货', paths: ['金融>证券/基金/期货'], site: 'securities', types: ['Internship'] },
  { slug: 'Mechanical', name: '机械', paths: ['生产制造>机械设计/制造'], site: 'mechanical', types: ['Campus'] },
  { slug: 'Electrical', name: '电气自动化', paths: ['生产制造>电气/自动化'], site: 'electrical', types: ['Campus'] },
  { slug: 'Automotive', name: '汽车', paths: ['生产制造>汽车研发/制造'], site: 'auto', types: ['Campus'] },
  { slug: 'Biopharma', name: '生物医药', paths: ['医疗健康>生物医药'], site: 'biopharma', types: ['Campus'] },
  // 2026-12-18 补齐岗位库完整职类（新增 18 个方向 / 25 仓）
  { slug: 'Project-Management', name: '技术项目管理', paths: ['技术>项目管理'], hallParams: { subcategory: '项目管理' }, types: ['Campus'] },
  { slug: 'HR', name: '人力资源', paths: ['人力/财务/行政>人力资源'], hallParams: { subcategory: '人力资源' } },
  { slug: 'Admin', name: '行政', paths: ['人力/财务/行政>行政'], hallParams: { subcategory: '行政' } },
  { slug: 'Legal', name: '法务', paths: ['人力/财务/行政>法务'], sitePath: '/jobs/industries/consulting.html', types: ['Campus'] },
  { slug: 'Finance', name: '金融银行保险', paths: ['金融>银行', '金融>保险', '金融>投融资', '金融>中后台'], sitePath: '/jobs/industries/finance.html', note: '含银行、保险、投融资与金融中后台岗位' },
  { slug: 'Design', name: '设计', paths: ['设计'], hallParams: { category: '设计' }, types: ['Internship'], note: '含视觉/交互设计、游戏设计、工业及平面设计岗位' },
  { slug: 'Quality-Safety', name: '质量安全', paths: ['生产制造>质量安全'], sitePath: '/jobs/industries/manufacturing.html' },
  { slug: 'Manufacturing-Ops', name: '生产营运', paths: ['生产制造>生产营运'], sitePath: '/jobs/industries/manufacturing.html', types: ['Campus'] },
  { slug: 'Chemical', name: '化工', paths: ['生产制造>化工'], sitePath: '/jobs/industries/chemicals.html', types: ['Campus'] },
  { slug: 'Energy-Environment', name: '能源环保', paths: ['生产制造>能源/地质', '生产制造>环保'], sitePath: '/jobs/industries/energy.html', types: ['Campus'] },
  { slug: 'Medical', name: '医疗临床', paths: ['医疗健康>医生/医技', '医疗健康>临床试验', '医疗健康>护士/护理', '医疗健康>医疗器械'], sitePath: '/jobs/industries/biopharma.html', types: ['Campus'], note: '含医生/医技、临床试验、护理与医疗器械岗位' },
  { slug: 'Construction', name: '建筑工程', paths: ['房地产/建筑'], sitePath: '/jobs/industries/construction.html', types: ['Campus'], note: '含工程管理、建筑规划设计与物业开发岗位' },
  { slug: 'Supply-Chain', name: '供应链物流', paths: ['供应链/物流'], sitePath: '/jobs/industries/logistics.html', types: ['Campus'], note: '含物流、仓储与交通运输岗位' },
  { slug: 'Procurement-Trade', name: '采购贸易', paths: ['采购/贸易'], hallParams: { category: '采购/贸易' }, types: ['Campus'], note: '含采购与进出口贸易岗位' },
  { slug: 'Education', name: '教育培训', paths: ['教育培训'], sitePath: '/jobs/industries/education.html', types: ['Campus'], note: '含教师、教研与教育产品研发岗位' },
  { slug: 'Media', name: '传媒影视直播', paths: ['直播/影视/传媒'], hallParams: { category: '直播/影视/传媒' }, note: '含影视媒体、采编写作与直播岗位' },
  { slug: 'Consulting', name: '咨询翻译法律', paths: ['咨询/翻译/法律'], sitePath: '/jobs/industries/consulting.html', note: '含管理咨询、调研分析、翻译与律师岗位' },
  { slug: 'Service', name: '零售餐饮服务', paths: ['服务业'], sitePath: '/jobs/industries/consumer.html', note: '含零售管培、餐饮运营与酒店服务岗位' },
];

// 痛点专题仓（2026-12-21 对标 jobright-ai Daily-H1B-Jobs-In-Tech 增设，待组织建仓权限到位后启用）
const SPECIALS = [
  {
    slug: 'SOE',
    repo: '2027-SOE-Campus',
    name: '国企央企校招',
    recruitTypes: 'campus',
    extraQuery: { company_tags: 'soe' },
    sitePath: '/qiuzhao/2027/yangqi.html',
    scope: '央企、省市国企及国有控股企业官网校招岗位（兼顾 2026 春招补录与 2027 校招）',
  },
  {
    slug: 'AI-LLM',
    repo: '2027-AI-LLM-Jobs',
    name: 'AI 大模型校招与实习',
    recruitTypes: 'campus,intern',
    extraQuery: { q: '大模型' },
    sitePath: '/jobs/industries/ai-llm.html',
    scope: '大模型算法、多模态、AI 应用研发与算力工程校招及实习岗位',
  },
  {
    slug: 'Overseas',
    repo: '2027-Overseas-Students-Campus',
    name: '海归留学生校招',
    recruitTypes: 'campus,intern',
    extraQuery: { overseas_students: 'true' },
    hallParams: { overseasStudents: 'true' },
    scope: '明确欢迎海外毕业生 / 留学生的校招与实习岗位',
  },
];

const TYPES = [
  { slug: 'Campus', value: 'campus', name: '校招' },
  { slug: 'Internship', value: 'intern', name: '实习' },
];
const built = (d, t) => !d.types || d.types.includes(t.slug);
const INDEX_REPO = '2027-Jobs';
const repoOf = (d, t) => `2027-${d.slug}-${t.slug}`;

if (!KEY) throw new Error('缺少环境变量 JINLI_API_KEY');
const config = JSON.parse(await readFile('config.json', 'utf8'));
const special = config.special && SPECIALS.find((s) => s.slug === config.special);
const direction = config.direction && DIRECTIONS.find((d) => d.slug === config.direction);
const type = config.type && TYPES.find((t) => t.slug === config.type);
if (config.special && !special) throw new Error(`config.json special 无效：${JSON.stringify(config)}`);
if (config.direction && (!direction || !type || !built(direction, type))) throw new Error(`config.json 无效：${JSON.stringify(config)}`);

// 总仓库：近 7 天、300 条、按一级职类分组；分方向/专题仓库放宽到近 30 天、200 条。
// 2026-12-21 对标 jobright-ai：大标题写入品牌名「锦鲤求职」、兼顾 2026 春招与 2027 校招双届词。
const plan = special
  ? {
    windowDays: 30, maxJobs: 200, maxPages: 3, groupBy: 'category', showType: special.recruitTypes.includes(','),
    recruitTypes: special.recruitTypes, categoryPaths: [], extraQuery: special.extraQuery || {},
    campaign: `2027_special_${special.slug}`.toLowerCase(),
    title: `2027 ${special.name}岗位清单（每日更新）· 锦鲤求职`,
    scope: special.scope,
  }
  : direction
  ? {
    windowDays: 30, maxJobs: 200, maxPages: 3, showType: false,
    groupBy: direction.paths.length === 1 && direction.paths[0].includes('>') ? 'category_l3' : 'subcategory',
    recruitTypes: type.value, categoryPaths: direction.paths, extraQuery: {},
    campaign: `2027_${direction.slug}_${type.slug}`.toLowerCase(),
    title: `2027 ${direction.name}${type.name}岗位清单（每日更新）· 锦鲤求职`,
    scope: `${direction.name}方向的${type.name}岗位${direction.note ? `（${direction.note}）` : ''}，兼顾 2026 届春招补录与 2027 届${type.name}`,
  }
  : {
    windowDays: 7, maxJobs: 300, maxPages: 10, groupBy: 'category', showType: true,
    recruitTypes: 'campus,social,intern', categoryPaths: [], extraQuery: {},
    campaign: '2027_jobs',
    title: '2027 校招、社招、实习岗位清单（每日更新）· 锦鲤求职',
    scope: '2026 届春招补录、2027 届校招、社招和实习岗位',
  };
// 接口调用量：总仓库每天最多 10 次、分方向/专题仓库每个最多 3 次，合计每月在后台月额度 8000 次以内

const beijingDate = (date) => new Date(date.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
const today = beijingDate(new Date());
const RUN = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}` : `local-${Date.now()}`;
const from = beijingDate(new Date(Date.now() - (plan.windowDays - 1) * 86400_000));

async function page(n) {
  const params = new URLSearchParams({
    recruit_types: plan.recruitTypes, posted_from: from, posted_to: today, sort: 'recent', page: String(n), size: String(PAGE_SIZE),
    ...plan.extraQuery,
  });
  for (const path of plan.categoryPaths) params.append('category_paths', path);
  const res = await fetch(`${API}/jobs?${params}`, {
    headers: { Authorization: `Bearer ${KEY}`, 'X-Request-Id': `${plan.campaign}-${RUN}-${n}` },
  });
  if (!res.ok) throw new Error(`岗位接口 ${res.status}：${(await res.text()).slice(0, 300)}`);
  return res.json();
}

const jobs = [];
const perCompany = new Map();
for (let n = 1; n <= plan.maxPages && jobs.length < plan.maxJobs; n++) {
  const body = await page(n);
  for (const job of body.items) {
    const company = job.brand || job.company;
    const count = perCompany.get(company) || 0;
    if (job.status !== 'open' || count >= MAX_PER_COMPANY) continue;
    perCompany.set(company, count + 1);
    jobs.push(job);
  }
  if (body.items.length < PAGE_SIZE) break;
}
const picked = jobs.slice(0, plan.maxJobs);
if (!picked.length) throw new Error(`${from}～${today} 没有拉到岗位，不覆盖旧清单`);

const UTM = `utm_source=github&utm_medium=joblist&utm_campaign=${plan.campaign}`;
const TYPE = { campus: '校招', social: '社招', intern: '实习' };
const esc = (text) => String(text ?? '').replace(/\|/g, '｜').replace(/\[/g, '【').replace(/\]/g, '】').replace(/\s+/g, ' ').trim();
const deadlineOf = (job) => {
  const d = job.deadline;
  if (!d) return '—';
  if (d.policy === 'dated' && d.deadline) return String(d.deadline).slice(0, 10);
  return { until_filled: '招满即止', long_term: '长期', rolling: '滚动' }[d.policy] ?? '—';
};

// 对标 jobright-ai：岗位名称直接做成加粗可点链接，连续同公司用 ↳ 对齐，减少冗余列方便移动端阅读
const renderTable = (list) => {
  let prevCompany = '';
  const lines = list.map((job) => {
    const link = `${SITE}/jobs/${job.id}.html?${UTM}&utm_content=${encodeURIComponent(job[plan.groupBy] || 'other')}`;
    const companyRaw = esc(job.brand || job.company);
    const companyCell = companyRaw === prevCompany ? '↳' : `**${companyRaw}**`;
    prevCompany = companyRaw;
    const titleCell = `**[${esc(job.title)}](${link})**`;
    const cells = [
      companyCell,
      titleCell,
      esc((job.cities || []).slice(0, 3).join('、')) || '—',
      ...(plan.showType ? [TYPE[job.recruit_type] ?? '—'] : []),
      job.posted_at ? beijingDate(new Date(job.posted_at)) : '—',
      deadlineOf(job),
    ];
    return `| ${cells.join(' | ')} |`;
  });
  const head = plan.showType
    ? '| 公司 | 岗位（点击投递） | 城市 | 类型 | 发布日 | 截止 |\n|---|---|---|---|---|---|'
    : '| 公司 | 岗位（点击投递） | 城市 | 发布日 | 截止 |\n|---|---|---|---|---|';
  return `${head}\n${lines.join('\n')}`;
};

// 按职类分组，数量多的排前面；前 8 类单列，其余并进「其他」
const groups = new Map();
for (const job of picked) {
  const key = job[plan.groupBy] || '其他';
  groups.set(key, [...(groups.get(key) || []), job]);
}
const ranked = [...groups.entries()].filter(([name]) => !name.startsWith('其他')).sort((a, b) => b[1].length - a[1].length);
const rest = [...[...groups.entries()].filter(([name]) => name.startsWith('其他')).flatMap(([, list]) => list), ...ranked.slice(8).flatMap(([, list]) => list)];
const sections = [...ranked.slice(0, 8), ...(rest.length ? [['其他', rest]] : [])];

// 同 GitHub 生成标题锚点的规则：转小写、去掉字母数字空格连字符以外的字符、空格换连字符
const anchor = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
const cta = `${SITE}/auto-apply.html?utm_source=github&utm_medium=readme_cta&utm_campaign=${plan.campaign}`;

const buildSitePage = () => {
  const utmSite = `utm_source=github&utm_medium=readme_site&utm_campaign=${plan.campaign}`;
  if (special) {
    if (special.sitePath) return `${SITE}${special.sitePath}?${utmSite}`;
    const q = new URLSearchParams({ tab: 'all', ...(special.hallParams || {}), from: 'github', intent: special.name });
    return `${SITE}/dashboard/jobs?${q.toString()}&${utmSite}`;
  }
  if (!direction) return `${SITE}/jobs/campus.html?${utmSite}`;
  if (direction.site) return `${SITE}/jobs/directions/${type.value}/${direction.site}.html?${utmSite}`;
  if (direction.sitePath) return `${SITE}${direction.sitePath}?${utmSite}`;
  if (direction.hallParams) {
    const q = new URLSearchParams({ tab: 'all', type: type.value, ...direction.hallParams, from: 'github', intent: `${direction.name}${type.name}` });
    return `${SITE}/dashboard/jobs?${q.toString()}&${utmSite}`;
  }
  return `${SITE}/jobs/${type.value}.html?${utmSite}`;
};

const sitePage = buildSitePage();
const siteLabel = special
  ? `锦鲤求职 · ${special.name}全量岗位`
  : direction
  ? `锦鲤求职 · ${direction.name}${type.name}全量岗位`
  : '锦鲤求职 · 全量校招与实习岗位';

const cell = (d, t) => {
  if (!built(d, t)) return '—';
  if (d === direction && t === type) return '**本页**';
  return `[${d.name}${t.name}](${ORG}/${repoOf(d, t)})`;
};
const nav = `| 方向 | 校招 | 实习 |
|---|---|---|
${DIRECTIONS.map((d) => `| ${d.name} | ${TYPES.map((t) => cell(d, t)).join(' | ')} |`).join('\n')}
| 全部方向 | [近 7 天新岗位汇总（校招/社招/实习）](${ORG}/${INDEX_REPO}) | |`;

const readme = `# ${plan.title}

最近 ${plan.windowDays} 天企业官网新发布的${plan.scope}，共 **${picked.length}** 个，每天自动更新。

最近更新：**${today}**（北京时间）｜⭐ 欢迎点击右上角 **Star / Watch** 收藏追更，不错过每日新增官网校招与实习岗位。

---

<div align="center">

<p><b>👇 一份简历批量投递这些岗位 · AI 帮你在企业官网填表（登录、验证码与提交由本人确认） 👇</b></p>

<p>
  <a href="${cta}">
    <img src="${ASSETS}/cta-auto-apply.svg" alt="锦鲤求职 AI 自动网申 · 一份简历批量投递" width="440" />
  </a>
</p>

<p>本页仅展示最新 <b>${picked.length}</b> 条。前往 <b><a href="${sitePage}">${siteLabel}</a></b> 按城市、学历、薪资筛选全量在招岗位：</p>

<p>
  <a href="${sitePage}">
    <img src="${ASSETS}/cta-filter-all.svg" alt="前往锦鲤求职官网筛选全量在招岗位" width="440" />
  </a>
</p>

</div>

---

## 目录

${sections.map(([name, list]) => `- [${name}](#${anchor(name)})（${list.length}）`).join('\n')}

${sections.map(([name, list]) => `## ${name}

${renderTable(list)}
`).join('\n')}
## 按方向看（锦鲤求职全职类岗位矩阵）

${nav}

## 说明

- 岗位来自企业官网和官方招聘系统公开发布的信息，只列在招岗位。投递以企业官网为准。
- 每天北京时间 9 点起自动更新，超过 ${plan.windowDays} 天或已停招的岗位会移出。
- 岗位信息有误、需要下架，或希望补充方向，请提 Issue。
`;

await writeFile('README.md', readme);
await writeFile('jobs.json', `${JSON.stringify({ updated: today, from, jobs: picked.map(({ snippet, ...job }) => job) }, null, 2)}\n`);
console.log(`已生成 ${picked.length} 个岗位，${sections.length} 类`);
