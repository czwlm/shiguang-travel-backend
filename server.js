const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;

function loadEnv() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;

  const lines = fs.readFileSync(file, "utf8")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);

  for (const line of lines) {
    const text = line.trim();
    if (!text || text.startsWith("#")) continue;

    const pos = text.indexOf("=");
    if (pos < 1) continue;

    const key = text.slice(0, pos).trim();
    let value = text.slice(pos + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnv();

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1";
const AMAP_KEY = process.env.AMAP_KEY || "";
const DEEPSEEK_KEY = process.env.DEEPSEEK_KEY || "";
const DEEPSEEK_BASE_URL =
  (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/$/, "");
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";
const GEO_DATA_BASE = "https://geo.datav.aliyun.com";
const GEO_CACHE_TTL = 24 * 60 * 60 * 1000;
const geoMapCache = new Map();
const streetCache = new Map();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf"
};

const STATIC_BLOCKLIST = new Set([
  ".env",
  "server.js",
  "build-offline.js"
]);
const STATIC_ALLOWED_EXTENSIONS = new Set(Object.keys(MIME));

const SPECIAL_REGIONS = [
  {
    keys: ["香港", "香港特别行政区", "hong kong"],
    city: "香港特别行政区",
    province: "香港特别行政区",
    adcode: "810000",
    attractions: [
      {
        name: "维多利亚港",
        address: "香港岛与九龙半岛之间",
        type: "港湾景观",
        wiki: "维多利亚港",
        description: "维多利亚港是香港最具代表性的海港景观，白天看城市轮廓，傍晚和夜间看灯光变化。",
        highlights: "港岛与九龙天际线、海滨长廊、夜景灯光",
        duration: "1～2 小时",
        bestTime: "傍晚到入夜",
        tips: "夜景与天气关系很大；海边风大，乘船注意保暖。"
      },
      {
        name: "太平山顶",
        address: "香港岛太平山",
        type: "城市观景",
        wiki: "太平山 (香港)",
        description: "太平山能俯瞰香港岛、密集楼群和维港，是理解香港立体城市形态的最佳位置之一。",
        highlights: "山顶观景台、环回步行径、维港俯瞰",
        duration: "2～4 小时",
        bestTime: "下午至黄昏",
        tips: "缆车和观景台可能排队，大雾天视野容易受影响。"
      },
      {
        name: "天星小轮",
        address: "中环、湾仔至尖沙咀航线",
        type: "渡轮体验",
        wiki: "天星小轮",
        description: "天星小轮把交通和观光结合在一起，可以在海面上观看维港两岸。",
        highlights: "海上视角、维港两岸、老式渡轮体验",
        duration: "约 30～60 分钟",
        bestTime: "日落到夜间",
        tips: "先确认当天班次和航线，甲板风较大。"
      },
      {
        name: "天坛大佛",
        address: "大屿山昂坪",
        type: "宗教与山景",
        wiki: "天坛大佛",
        description: "天坛大佛位于大屿山昂坪，可结合昂坪缆车、寺院和大屿山山景安排半天。",
        highlights: "户外青铜大佛、昂坪广场、大屿山山景",
        duration: "半天",
        bestTime: "上午",
        tips: "缆车可能检修或受天气影响，出发前确认运营情况。"
      },
      {
        name: "庙街夜市",
        address: "九龙油麻地",
        type: "街区夜市",
        wiki: "庙街 (香港)",
        description: "庙街以夜间摊档、街边小吃、灯牌和市井气氛闻名，适合体验九龙日常。",
        highlights: "夜间摊档、街头小吃、霓虹街景",
        duration: "1～2 小时",
        bestTime: "傍晚至夜间",
        tips: "不同摊位营业时间不同；人多时保管好随身物品。"
      },
      {
        name: "大澳渔村",
        address: "大屿山西部",
        type: "渔村与棚屋",
        wiki: "大澳",
        description: "大澳保留渔村、水道和水上棚屋景观，与高楼都市形成明显反差。",
        highlights: "水上棚屋、小桥水道、渔村老街",
        duration: "半天",
        bestTime: "上午至下午",
        tips: "距市区较远，需要预留交通时间，海上活动受天气影响。"
      }
    ]
  },
  {
    keys: ["澳门", "澳门特别行政区", "macau", "macao"],
    city: "澳门特别行政区",
    province: "澳门特别行政区",
    adcode: "820000",
    attractions: [
      {
        name: "大三巴牌坊",
        address: "澳门半岛大三巴街",
        type: "历史建筑",
        wiki: "大三巴牌坊",
        description: "大三巴牌坊是圣保禄教堂遗址的前壁，石雕层次丰富，是澳门历史城区最醒目的地标。",
        highlights: "石雕前壁、石阶、恋爱巷周边",
        duration: "1～1.5 小时",
        bestTime: "清晨",
        tips: "白天游客很多，石阶较陡，雨天注意防滑。"
      },
      {
        name: "议事亭前地",
        address: "澳门半岛新马路",
        type: "历史街区",
        wiki: "议事亭前地",
        description: "议事亭前地由波浪纹地面和葡式建筑组成，适合徒步串联澳门历史城区。",
        highlights: "波浪纹地面、历史建筑、步行街",
        duration: "1～2 小时",
        bestTime: "上午或傍晚",
        tips: "可与大三巴、岗顶一带连续安排，注意人流。"
      },
      {
        name: "妈阁庙",
        address: "澳门半岛妈阁街",
        type: "历史庙宇",
        wiki: "妈阁庙",
        description: "妈阁庙依山面海，是澳门历史悠久的庙宇，建筑、石刻和山路结合。",
        highlights: "山门、石刻、庙宇院落",
        duration: "45～90 分钟",
        bestTime: "上午",
        tips: "进入庙宇保持安静，留意开放时间和参拜礼仪。"
      },
      {
        name: "澳门旅游塔",
        address: "澳门半岛南湾湖边",
        type: "城市地标",
        wiki: "澳门旅游塔",
        description: "旅游塔可以俯瞰澳门半岛、水域和远处岛屿，适合能见度好的时候登高。",
        highlights: "高空观景、城市全景、湖岸",
        duration: "1～2 小时",
        bestTime: "日落前",
        tips: "高空项目可能受天气影响。"
      },
      {
        name: "官也街",
        address: "氹仔旧城区",
        type: "美食街区",
        wiki: "官也街",
        description: "官也街和周边保留氹仔旧城尺度，小吃、手信和咖啡馆集中。",
        highlights: "手信店、本地小吃、彩色街屋",
        duration: "1～2 小时",
        bestTime: "上午至下午",
        tips: "热门店铺可能排队，先确认营业时间。"
      },
      {
        name: "路环旧市区",
        address: "澳门路环岛",
        type: "海岛街区",
        wiki: "路环",
        description: "路环节奏较慢，有海滨、小街、咖啡馆和自然步道。",
        highlights: "海滨散步、旧街小巷、自然步道",
        duration: "半天",
        bestTime: "上午至下午",
        tips: "公交和步行距离需要提前规划。"
      }
    ]
  },
  {
    keys: ["台湾", "台湾省", "taiwan"],
    city: "台湾省",
    province: "台湾省",
    adcode: "710000",
    attractions: [
      {
        name: "台北101",
        address: "台北市信义区",
        type: "城市地标",
        wiki: "台北101",
        description: "台北101观景层可以俯瞰台北盆地，周边是城市商圈。",
        highlights: "高层观景、台北全景、信义商圈",
        duration: "1.5～2.5 小时",
        bestTime: "傍晚",
        tips: "观景体验受天气影响，节假日提前查开放信息。"
      },
      {
        name: "台北故宫博物院",
        address: "台北市士林区",
        type: "博物馆",
        wiki: "国立故宫博物院",
        description: "收藏大量中华文物与艺术品，展品轮换，适合按兴趣慢看。",
        highlights: "书画、器物、常设展与特展",
        duration: "半天",
        bestTime: "上午",
        tips: "先查看当周展览和开放日期。"
      },
      {
        name: "日月潭",
        address: "南投县鱼池乡",
        type: "湖泊景观",
        wiki: "日月潭",
        description: "日月潭由山、湖、码头和环湖道路构成，适合骑行和慢游。",
        highlights: "湖面山景、环湖骑行、清晨码头",
        duration: "半天至一天",
        bestTime: "清晨或傍晚",
        tips: "环湖路线较长，先确定体力与交通方式。"
      },
      {
        name: "太鲁阁国家公园",
        address: "花莲县与台中市交界",
        type: "峡谷山景",
        wiki: "太鲁阁国家公园",
        description: "太鲁阁以大理石峡谷、峭壁和山路闻名，地貌特色鲜明。",
        highlights: "峡谷峭壁、步道、山间公路",
        duration: "半天至一天",
        bestTime: "上午",
        tips: "落石、降雨和交通管制常见，必须提前查看开放情况。"
      },
      {
        name: "九份老街",
        address: "新北市瑞芳区",
        type: "山城老街",
        wiki: "九份",
        description: "九份依山而建，石阶、窄巷、茶楼和山坡房屋形成立体街景。",
        highlights: "山城石阶、老街茶楼、傍晚灯火",
        duration: "2～4 小时",
        bestTime: "下午至傍晚",
        tips: "周末和假期人潮很多，提前安排返程。"
      },
      {
        name: "阿里山",
        address: "嘉义县阿里山乡",
        type: "森林与山地",
        wiki: "阿里山",
        description: "阿里山以森林、山地铁路、日出和云雾闻名。",
        highlights: "森林步道、山地铁路、日出与云海",
        duration: "一天",
        bestTime: "清晨",
        tips: "早晚温差明显，看日出需要很早出发。"
      },
      {
        name: "垦丁国家公园",
        address: "屏东县恒春半岛",
        type: "海滨与自然",
        wiki: "垦丁国家公园",
        description: "垦丁拥有海岸、珊瑚礁、草原和热带植物。",
        highlights: "海岸线、灯塔、草原、海滨公路",
        duration: "一天",
        bestTime: "上午至傍晚",
        tips: "日照和风力较强，注意防晒补水。"
      }
    ]
  }
];

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("请求内容过大"));
      }
    });

    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("JSON 格式错误"));
      }
    });

    req.on("error", reject);
  });
}

async function amap(endpoint, params) {
  if (!AMAP_KEY) throw new Error("尚未配置 AMAP_KEY");

  const url = new URL(`https://restapi.amap.com/v3/${endpoint}`);

  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  url.searchParams.set("key", AMAP_KEY);

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`高德接口网络错误：${response.status}`);
  }

  const data = await response.json();

  if (String(data.status) !== "1") {
    throw new Error(data.info || "高德接口返回错误");
  }

  return data;
}

function extractJson(text) {
  const source = String(text || "").trim();

  try {
    return JSON.parse(source);
  } catch {}

  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");

  if (start >= 0 && end > start) {
    return JSON.parse(source.slice(start, end + 1));
  }

  throw new Error("模型没有返回有效 JSON");
}

async function deepseek(messages, jsonMode = true) {
  if (!DEEPSEEK_KEY) throw new Error("尚未配置 DEEPSEEK_KEY");

  const body = {
    model: DEEPSEEK_MODEL,
    messages,
    temperature: 0.6,
    max_tokens: 2800
  };

  if (jsonMode) {
    body.response_format = { type: "json_object" };
  }

  const response = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${DEEPSEEK_KEY}`
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(
      `DeepSeek 接口错误：${response.status} ${message.slice(0, 200)}`
    );
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || "";
}

function photosFromPoi(poi) {
  const photos = Array.isArray(poi?.photos)
    ? poi.photos.map(photo => typeof photo === "string" ? photo : photo.url)
    : [];

  return [...new Set(photos.filter(Boolean))].slice(0, 8);
}

function cleanPoi(poi) {
  return {
    name: poi?.name || "",
    address: typeof poi?.address === "string" ? poi.address : "",
    type: poi?.type || "",
    city: typeof poi?.cityname === "string" ? poi.cityname : "",
    district: typeof poi?.adname === "string" ? poi.adname : "",
    location: typeof poi?.location === "string" ? poi.location : "",
    photos: photosFromPoi(poi),
    description: "",
    highlights: "",
    duration: "",
    bestTime: "",
    tips: ""
  };
}

async function normalizePois(pois) {
  const map = new Map();

  for (const item of pois || []) {
    if (!item || !item.name) continue;

    const key = `${item.name}|${item.address || ""}`;
    const cleaned = cleanPoi(item);

    if (!map.has(key)) {
      map.set(key, cleaned);
      continue;
    }

    const existing = map.get(key);
    existing.photos = [
      ...new Set([...(existing.photos || []), ...(cleaned.photos || [])])
    ].slice(0, 8);
  }

  return [...map.values()].slice(0, 16);
}

function detectSpecialRegion(place) {
  const value = String(place || "").replace(/\s+/g, "").toLowerCase();

  return SPECIAL_REGIONS.find(region =>
    region.keys.some(key =>
      value.includes(key.toLowerCase()) ||
      key.toLowerCase().includes(value)
    )
  ) || null;
}

async function wikiImage(title) {
  try {
    const url = new URL("https://zh.wikipedia.org/w/api.php");

    url.searchParams.set("action", "query");
    url.searchParams.set("titles", title);
    url.searchParams.set("redirects", "1");
    url.searchParams.set("prop", "pageimages");
    url.searchParams.set("piprop", "thumbnail|original");
    url.searchParams.set("pithumbsize", "1400");
    url.searchParams.set("format", "json");
    url.searchParams.set("origin", "*");

    const response = await fetch(url, {
      headers: {
        "User-Agent": "Shiguangxia-Local-Travel-Prototype/1.0"
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!response.ok) return "";

    const data = await response.json();
    const page = Object.values(data?.query?.pages || {})[0];

    return page?.thumbnail?.source || page?.original?.source || "";
  } catch (error) {
    console.warn(`维基图片获取失败：${title}`, error.message);
    return "";
  }
}

async function amapPlaceByName(name) {
  try {
    const data = await amap("place/text", {
      keywords: name,
      offset: 4,
      page: 1,
      extensions: "all"
    });

    const items = await normalizePois(data.pois);

    return (
      items.find(item =>
        item.photos?.length &&
        (item.name.includes(name) || name.includes(item.name))
      ) ||
      items.find(item => item.photos?.length) ||
      null
    );
  } catch {
    return null;
  }
}

async function buildSpecialAttractions(region) {
  return Promise.all(region.attractions.map(async item => {
    const amapPlace = await amapPlaceByName(item.name);
    const photo = amapPlace?.photos?.[0] || await wikiImage(item.wiki || item.name);

    return {
      name: item.name,
      address: item.address,
      type: item.type,
      city: region.city,
      district: item.address,
      location: amapPlace?.location || "",
      photos: photo ? [photo] : [],
      source: amapPlace?.photos?.[0] ? "高德地图" : "维基共享资源",
      description: item.description,
      highlights: item.highlights,
      duration: item.duration,
      bestTime: item.bestTime,
      tips: item.tips
    };
  }));
}

function fallbackOptions(city, pois, weather, preferences) {
  const names = pois.map(item => item.name).filter(Boolean);
  const a = names[0] || `${city}当地公园或安静街区`;
  const b = names[1] || `${city}当地市场与老街`;
  const c = names[2] || `${city}适合傍晚散步的地方`;
  const prefText = preferences?.length
    ? preferences.join("、")
    : "慢逛与当地体验";

  return {
    city,
    weather: weather || null,
    candidates: pois,
    options: [
      {
        name: "安静慢逛",
        duration: "2～4 小时",
        route: [a, "附近茶饮或咖啡馆", a],
        why: [
          `优先选择${a}，更贴近你的“${prefText}”偏好。`,
          "路线集中，交通和体力消耗较低。"
        ],
        tradeoffs: ["热门时段可能比想象中拥挤。"],
        tips: ["尽量上午出发，并提前确认开放时间。"]
      },
      {
        name: "当地味道与街巷",
        duration: "半天到一天",
        route: [a, b, "本地小吃或市场", "傍晚散步"],
        why: [
          `把${a}和${b}放在同一条动线里，少走回头路。`,
          "既能看到环境，也能接触本地人的日常。"
        ],
        tradeoffs: ["市场和小店营业时间需要出发前确认。"],
        tips: ["准备一间附近备选店，不要把行程押在单店上。"]
      },
      {
        name: "轻松看风景",
        duration: "2～3 小时",
        route: [b, c, "适合看日落或夜景的位置"],
        why: [
          `${c}适合放在后半段，节奏更轻松。`,
          "保留临时改变路线的空间。"
        ],
        tradeoffs: ["傍晚光线和返程交通需要提前确认。"],
        tips: ["夜晚选择照明好、离公共交通近的出口。"]
      }
    ],
    source: "local-fallback"
  };
}

function getWeatherFromLive(live) {
  if (!live) return null;

  return {
    province: live.province,
    city: live.city,
    text: live.weather,
    temperature: live.temperature,
    wind: live.winddirection,
    humidity: live.humidity,
    updated: live.reporttime
  };
}

function fallbackNationwideRegions(preferences) {
  const text = preferences.join(" ");

  if (/海|岛|沙滩/.test(text)) {
    return [
      { city: "厦门", province: "福建省", title: "海风与沙茶香", poiKeywords: ["海滩", "公园", "小吃"], reason: "滨海城市既能看海，也有适合慢慢走的街区和丰富小吃。" },
      { city: "青岛", province: "山东省", title: "红瓦与海港", poiKeywords: ["海滨", "公园", "老建筑"], reason: "海岸线、红瓦老城和坡路构成节奏舒服的城市漫游。" },
      { city: "海口", province: "海南省", title: "椰风与骑楼", poiKeywords: ["海湾", "公园", "骑楼"], reason: "气候温暖，适合海滨散步、老街和慢节奏旅行。" },
      { city: "大理", province: "云南省", title: "洱海与苍山", poiKeywords: ["洱海", "古镇", "公园"], reason: "湖泊、村落和山线结合，适合不赶路的行程。" }
    ];
  }

  if (/古|历史|博物|建筑|书/.test(text)) {
    return [
      { city: "西安", province: "陕西省", title: "城墙与古都", poiKeywords: ["城墙", "博物馆", "古街"], reason: "历史遗址密集，城墙、博物馆和老街可以组成完整路线。" },
      { city: "苏州", province: "江苏省", title: "园林与旧街", poiKeywords: ["园林", "博物馆", "古街"], reason: "园林、水巷和旧街尺度细腻，适合慢走。" },
      { city: "景德镇", province: "江西省", title: "窑火与器物", poiKeywords: ["古窑", "博物馆", "陶艺"], reason: "历史窑址、工作室和市集集中，适合喜欢器物的人。" },
      { city: "北京", province: "北京市", title: "胡同与古建", poiKeywords: ["公园", "古建筑", "博物馆"], reason: "历史建筑、公园和城市街区选择丰富。" }
    ];
  }

  if (/吃|美食|小吃|咖啡|茶/.test(text)) {
    return [
      { city: "成都", province: "四川省", title: "茶馆与小吃", poiKeywords: ["公园", "茶馆", "小吃"], reason: "茶馆、街巷和多样小吃适合边吃边逛。" },
      { city: "西安", province: "陕西省", title: "面食与古街", poiKeywords: ["古街", "博物馆", "小吃"], reason: "历史街区和面食文化结合，步行体验丰富。" },
      { city: "厦门", province: "福建省", title: "沙茶与海风", poiKeywords: ["公园", "小吃", "海滩"], reason: "海滨散步和本地味道可以放进同一天。" },
      { city: "重庆", province: "重庆市", title: "山城与火锅", poiKeywords: ["公园", "步道", "夜景"], reason: "立体街巷、江景和夜间餐饮有强烈辨识度。" }
    ];
  }

  return [
    { city: "成都", province: "四川省", title: "公园与松弛生活", poiKeywords: ["公园", "森林", "茶馆"], reason: "绿意、茶馆和慢节奏街区适合安静旅行。" },
    { city: "杭州", province: "浙江省", title: "湖边漫步", poiKeywords: ["公园", "湖", "古街"], reason: "湖岸、山林和旧街适合半天到一天的慢逛。" },
    { city: "大理", province: "云南省", title: "苍山与洱海", poiKeywords: ["洱海", "公园", "古镇"], reason: "湖风、村落和山线能让行程自然慢下来。" },
    { city: "宜兴", province: "江苏省", title: "竹海与陶都", poiKeywords: ["竹海", "公园", "古镇"], reason: "竹林、湖泊和陶艺文化适合安静且有手作感的旅行。" },
    { city: "伊春", province: "黑龙江省", title: "森林与小兴安岭", poiKeywords: ["森林公园", "林区", "公园"], reason: "森林覆盖率高，适合以自然和清静为主的旅行。" }
  ];
}

async function handleNationwidePlan(res, input, preferences, exclude) {
  let regions = [];

  try {
    const prompt = `
你负责从中国范围内选出4到5个差异明显的代表地区。
必须满足用户偏好；不要重复同一省份；不要选择 exclude 中已有方案名对应的城市。
每个地区使用真实、规范的地级市或县级市名称，方便高德地图检索。
只输出 JSON：
{
  "regions": [
    {
      "city": "规范城市名",
      "province": "省份",
      "title": "简短主题名",
      "reason": "为什么适合用户的具体理由，1到2句",
      "poiKeywords": ["两个适合高德检索的地点关键词"],
      "duration": "建议时长",
      "tradeoff": "不适合什么情况",
      "tips": "出发建议"
    }
  ]
}
`;
    const data = extractJson(await deepseek([
      { role: "system", content: prompt },
      {
        role: "user",
        content: JSON.stringify({
          input,
          preferences,
          exclude,
          requirement: "用户选择全国范围，请给出多个不同地区"
        })
      }
    ]));

    if (Array.isArray(data.regions)) {
      regions = data.regions.filter(item => item && item.city).slice(0, 5);
    }
  } catch (error) {
    console.warn("全国地区筛选失败，使用备用推荐：", error.message);
  }

  if (regions.length < 2) {
    regions = fallbackNationwideRegions(preferences);
  }

  const options = [];
  const candidates = [];

  for (const region of regions.slice(0, 5)) {
    try {
      const geoData = await amap("geocode/geo", { address: region.city });
      const geo = geoData.geocodes?.[0];
      if (!geo) continue;

      const city = typeof geo.city === "string" && geo.city
        ? geo.city
        : (typeof geo.province === "string" && geo.province ? geo.province : region.city);
      const adcode = geo.adcode || "";
      const keywords = Array.isArray(region.poiKeywords) && region.poiKeywords.length
        ? region.poiKeywords.slice(0, 2)
        : ["公园"];

      let pois = [];

      for (const keyword of keywords) {
        try {
          const result = await amap("place/text", {
            keywords: keyword,
            city: adcode || city,
            citylimit: "true",
            offset: 7,
            page: 1,
            extensions: "all"
          });
          const cleaned = await normalizePois(result.pois);
          pois.push(...cleaned);
        } catch (error) {
          console.warn(`全国 ${region.city} 搜索失败：`, keyword, error.message);
        }
      }

      if (!pois.length) {
        try {
          const fallbackResult = await amap("place/text", {
            keywords: "景点",
            city: adcode || city,
            citylimit: "true",
            offset: 8,
            page: 1,
            extensions: "all"
          });
          pois = await normalizePois(fallbackResult.pois);
        } catch {}
      }

      const unique = await normalizePois(pois);

      if (!unique.length) continue;

      candidates.push(...unique);
      const route = unique.slice(0, 3).map(item => item.name);

      options.push({
        name: `${region.city} · ${region.title || "城市漫游"}`,
        duration: region.duration || "半日到一日",
        route,
        why: [
          region.reason || `符合你的“${preferences.join("、")}”偏好。`,
          `高德在${city}找到了${unique.slice(0, 2).map(x => x.name).join("、")}等真实地点。`,
          "这只是全国范围中的一个代表地区，可以点击“换一批”继续探索其它地区。"
        ],
        tradeoffs: [
          region.tradeoff || "季节、天气和开放时间会改变实际体验。"
        ],
        tips: [
          region.tips || "出发前确认开放时间和交通，不要把行程押在单个店铺。"
        ]
      });
    } catch (error) {
      console.warn(`全国地区处理失败：${region.city}`, error.message);
    }
  }

  if (!options.length) {
    return sendJson(res, 200, {
      ...fallbackOptions("全国", [], null, preferences),
      scope: "nationwide",
      error: "没有查到可用的全国代表地区"
    });
  }

  sendJson(res, 200, {
    city: `全国 · ${options.length} 个推荐地区`,
    weather: null,
    candidates,
    options,
    scope: "nationwide",
    source: "deepseek-amap-nationwide"
  });
}

async function handleHealth(res) {
  sendJson(res, 200, {
    ok: true,
    amapConfigured: Boolean(AMAP_KEY),
    deepseekConfigured: Boolean(DEEPSEEK_KEY),
    specialRegions: ["香港特别行政区", "澳门特别行政区", "台湾省"],
    nationwideScope: true,
    port: PORT
  });
}

async function handleRegions(res, url) {
  const keywords = url.searchParams.get("keywords") || "";
  const data = await amap("config/district", {
    keywords,
    subdistrict: "1",
    extensions: "base"
  });

  const districts = (data.districts || []).map(item => ({
    adcode: item.adcode || "",
    name: item.name || "",
    center: item.center || "",
    level: item.level || "",
    children: (item.districts || []).map(child => ({
      adcode: child.adcode || "",
      name: child.name || "",
      center: child.center || "",
      level: child.level || ""
    }))
  }));

  sendJson(res, 200, { districts });
}

async function handleMapGeo(res, url) {
  const adcode = String(url.searchParams.get("adcode") || "")
    .replace(/\D/g, "")
    .slice(0, 6);
  const full = url.searchParams.get("full") !== "0";

  if (!/^\d{6}$/.test(adcode)) {
    return sendJson(res, 400, { error: "缺少有效的 6 位行政区代码" });
  }

  const cacheKey = `${adcode}:${full ? "full" : "outline"}`;
  const cached = geoMapCache.get(cacheKey);

  if (cached && Date.now() - cached.time < GEO_CACHE_TTL) {
    res.setHeader("Cache-Control", "public, max-age=86400");
    return sendJson(res, 200, cached.data);
  }

  const suffix = full ? "_full" : "";
  const targets = adcode === "710000"
    ? [
        "https://geojson.cn/api/china/710000.json",
        `${GEO_DATA_BASE}/areas_v3/bound/${adcode}${suffix}.json`,
        `${GEO_DATA_BASE}/areas_v2/bound/${adcode}${suffix}.json`
      ]
    : [
    `${GEO_DATA_BASE}/areas_v3/bound/${adcode}${suffix}.json`,
    `${GEO_DATA_BASE}/areas_v2/bound/${adcode}${suffix}.json`
      ];
  let lastError = null;

  for (const target of targets) {
    try {
      const options = {
        headers: { "User-Agent": "shanshi-travel-map/1.0" }
      };

      if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) {
        options.signal = AbortSignal.timeout(12000);
      }

      const response = await fetch(target, options);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      let data = await response.json();

      if (!data || !Array.isArray(data.features) || !data.features.length) {
        throw new Error("地图数据为空");
      }

      if (/geojson\.cn/i.test(target)) {
        data = {
          ...data,
          features: data.features.map(feature => {
            const properties = feature.properties || {};
            return {
              ...feature,
              properties: {
                ...properties,
                name: String(properties.fullname || properties.name || "").trim(),
                adcode: String(properties.code || properties.adcode || "")
                  .replace(/\D/g, "")
                  .slice(0, 6),
                level: "district"
              }
            };
          })
        };
      }

      geoMapCache.set(cacheKey, { time: Date.now(), data });
      res.setHeader("Cache-Control", "public, max-age=86400");
      return sendJson(res, 200, data);
    } catch (error) {
      lastError = error;
    }
  }

  return sendJson(res, 502, {
    error: `地图调取失败：${lastError?.message || "未知错误"}`
  });
}

async function handleStreets(res, url) {
  const adcode = String(url.searchParams.get("adcode") || "")
    .replace(/\D/g, "")
    .slice(0, 6);

  if (!/^\d{6}$/.test(adcode)) {
    return sendJson(res, 400, { error: "缺少有效的县级行政区代码" });
  }

  const cached = streetCache.get(adcode);
  if (cached && Date.now() - cached.time < GEO_CACHE_TTL) {
    return sendJson(res, 200, cached.data);
  }

  const data = await amap("config/district", {
    keywords: adcode,
    subdistrict: "1",
    extensions: "base"
  });

  const district =
    (data.districts || []).find(item => String(item.adcode || "") === adcode) ||
    (data.districts || [])[0] ||
    null;

  const streets = (district?.districts || [])
    .map(item => ({
      name: extraText(item.name),
      adcode: String(item.adcode || "").replace(/\D/g, ""),
      center: extraText(item.center),
      level: extraText(item.level) || "street"
    }))
    .filter(item => item.name && /^[-+]?\d+(\.\d+)?,[-+]?\d+(\.\d+)?$/.test(item.center));

  const result = {
    adcode,
    name: extraText(district?.name),
    streets,
    source: "高德地图",
    updatedAt: new Date().toLocaleString()
  };

  streetCache.set(adcode, { time: Date.now(), data: result });
  return sendJson(res, 200, result);
}

async function handleCityGuide(res, url) {
  const place = (url.searchParams.get("place") || "").trim();
  if (!place) return sendJson(res, 400, { error: "缺少 place 参数" });

  const special = detectSpecialRegion(place);
  let geo = null;
  let weather = null;
  let attractions = [];

  try {
    const geoData = await amap("geocode/geo", { address: place });
    geo = geoData.geocodes?.[0] || null;
  } catch (error) {
    if (!special) throw error;
  }

  if (!geo && !special) throw new Error("没有找到这个地点");

  const city = special?.city ||
    extraText(geo?.city) ||
    extraText(geo?.province) ||
    place;
  const province = special?.province || extraText(geo?.province);
  const district = special?.district || extraText(geo?.district);
  const adcode = special?.adcode || geo?.adcode || "";

  if (adcode) {
    try {
      const weatherData = await amap("weather/weatherInfo", {
        city: adcode,
        extensions: "base"
      });
      weather = getWeatherFromLive(weatherData.lives?.[0]);
    } catch {}
  }

  try {
    const poiData = await amap("place/text", {
      keywords: "景点",
      city: adcode || city,
      citylimit: "true",
      offset: 16,
      page: 1,
      extensions: "all"
    });
    attractions = await normalizePois(poiData.pois);
  } catch (error) {
    console.warn("高德景点获取失败：", error.message);
  }

  let source = attractions.length ? "高德地图" : "";

  if (special) {
    const extra = await buildSpecialAttractions(special);
    const map = new Map();

    [...extra, ...attractions].forEach(item => {
      const old = map.get(item.name);
      if (!old || (!old.photos?.length && item.photos?.length)) {
        map.set(item.name, item);
      }
    });

    attractions = [...map.values()].slice(0, 12);
    source = "高德地图／详细备用资料／维基共享资源";
  }

  sendJson(res, 200, {
    place,
    formattedAddress: special?.province ||
      (typeof geo?.formatted_address === "string" ? geo.formatted_address : place),
    city,
    province,
    district,
    adcode,
    location: typeof geo?.location === "string" ? geo.location : "",
    weather,
    attractions,
    source
  });
}

async function handlePlan(req, res) {
  const body = await readJson(req);
  const input = String(body.input || "").trim();
  const preferences = Array.isArray(body.preferences)
    ? body.preferences.map(String)
    : [];
  const explicitDestination = String(body.destination || "").trim();
  const exclude = Array.isArray(body.exclude)
    ? body.exclude.map(String)
    : [];

  if (!DEEPSEEK_KEY) {
    return sendJson(res, 503, { error: "尚未配置 DEEPSEEK_KEY" });
  }

  const nationwide =
    /(^|[\s，,。])(全国|全国范围|全中国|整个中国|国内|不限城市|中国各地)(?=$|[\s，,。])/.test(
      `${explicitDestination} ${input}`
    );

  const parsePrompt = `
你是旅行意图解析器。只输出 JSON，不要解释。
格式：
{
  "needsLocation": false,
  "clarifyingQuestion": "",
  "destination": "城市、区县、景区或省份",
  "preferences": ["从用户原话中提取的偏好"],
  "poiKeywords": ["地点关键词，最多3个"]
}
如果用户只说了“安静、树木多”且没有给出任何地点范围，把 needsLocation 设为 true 并询问范围。
用户说的是全国范围时，不需要询问城市，destination 填“全国”。
`;

  const parsed = extractJson(await deepseek([
    { role: "system", content: parsePrompt },
    {
      role: "user",
      content: JSON.stringify({
        input,
        selectedPreferences: preferences,
        explicitDestination
      })
    }
  ]));

  const mergedPreferences = [
    ...new Set([...preferences, ...(parsed.preferences || [])])
  ];

  if (nationwide) {
    return await handleNationwidePlan(
      res,
      input,
      mergedPreferences,
      exclude
    );
  }

  const destination = explicitDestination || parsed.destination || "";

  if (!destination) {
    return sendJson(res, 200, {
      needsLocation: true,
      question: parsed.clarifyingQuestion ||
        "你想在哪个城市、区县或附近寻找？"
    });
  }

  const special = detectSpecialRegion(destination);
  let geo = null;

  try {
    const geoData = await amap("geocode/geo", { address: destination });
    geo = geoData.geocodes?.[0] || null;
  } catch (error) {
    if (!special) throw error;
  }

  if (!geo && !special) throw new Error(`没有找到地点：${destination}`);

  const fullCity = special?.city ||
    (typeof geo?.city === "string" && geo.city ? geo.city : geo?.province || destination);
  const adcode = special?.adcode || geo?.adcode || "";
  const keywords = Array.isArray(parsed.poiKeywords) && parsed.poiKeywords.length
    ? parsed.poiKeywords.slice(0, 3)
    : ["公园"];
  const poiResults = [];

  for (const keyword of keywords) {
    try {
      const result = await amap("place/text", {
        keywords: keyword,
        city: adcode || fullCity,
        citylimit: "true",
        offset: 10,
        page: 1,
        extensions: "all"
      });
      poiResults.push(...(result.pois || []));
    } catch (error) {
      console.warn(`POI 搜索失败：${keyword}`, error.message);
    }
  }

  let candidates = await normalizePois(poiResults);
  let weather = null;

  if (adcode) {
    try {
      const weatherData = await amap("weather/weatherInfo", {
        city: adcode,
        extensions: "base"
      });
      weather = getWeatherFromLive(weatherData.lives?.[0]);
    } catch {}
  }

  if (special && candidates.length < 3) {
    const specialCandidates = await buildSpecialAttractions(special);
    const map = new Map();

    [...specialCandidates, ...candidates].forEach(item => {
      const old = map.get(item.name);
      if (!old || (!old.photos?.length && item.photos?.length)) {
        map.set(item.name, item);
      }
    });

    candidates = [...map.values()].slice(0, 16);
  }

  const fallback = fallbackOptions(
    fullCity,
    candidates,
    weather,
    mergedPreferences
  );

  if (!candidates.length) {
    return sendJson(res, 200, fallback);
  }

  const planPrompt = `
你是务实、细心的旅行规划助手。
只能使用提供的地点候选，不得编造不存在的景点、店铺、营业状态、照片或实时信息。
selectedPreferences 中可能包含用户自定义要求，必须逐条考虑并说明。
地点候选中的 description、highlights、duration、bestTime、tips 可用于生成具体说明。
生成4到5套明显不同的方案，不要与 exclude 中已有方案名称重复。
只输出 JSON：
{
  "city": "",
  "options": [
    {
      "name": "",
      "duration": "",
      "route": ["地点1", "地点2", "地点3"],
      "why": ["理由1", "理由2", "理由3"],
      "tradeoffs": ["限制或缺点"],
      "tips": ["注意事项"]
    }
  ]
}
`;

  try {
    const planData = extractJson(await deepseek([
      { role: "system", content: planPrompt },
      {
        role: "user",
        content: JSON.stringify({
          originalInput: input,
          selectedPreferences: preferences,
          parsedPreferences: parsed.preferences || [],
          destinationRequirement: destination,
          resolvedCity: fullCity,
          weather,
          placeCandidates: candidates,
          exclude
        })
      }
    ]));

    sendJson(res, 200, {
      city: planData.city || fullCity,
      weather,
      candidates,
      options: Array.isArray(planData.options)
        ? planData.options.slice(0, 5)
        : fallback.options,
      scope: "city",
      source: special ? "deepseek-amap-wikimedia" : "deepseek-amap"
    });
  } catch (error) {
    console.warn("AI 方案生成失败，使用备用方案：", error.message);
    sendJson(res, 200, {
      ...fallback,
      scope: "city",
      warning: "AI 生成失败，已使用本地备用方案"
    });
  }
}

function isAllowedPhotoHost(hostname) {
  return [
    "amap.com",
    "autonavi.com",
    "gaode.com",
    "wikipedia.org",
    "wikimedia.org"
  ].some(domain =>
    hostname === domain || hostname.endsWith("." + domain)
  );
}

async function handleImageProxy(res, url) {
  const rawUrl = url.searchParams.get("url");
  if (!rawUrl) return sendJson(res, 400, { error: "缺少 url 参数" });

  let target;

  try {
    target = new URL(rawUrl);
  } catch {
    return sendJson(res, 400, { error: "图片地址无效" });
  }

  if (
    !["http:", "https:"].includes(target.protocol) ||
    !isAllowedPhotoHost(target.hostname)
  ) {
    return sendJson(res, 403, { error: "不允许代理这个图片来源" });
  }

  const wiki = target.hostname.includes("wikipedia") ||
    target.hostname.includes("wikimedia");

  const fetchOptions = {
    headers: {
      "User-Agent": "Mozilla/5.0",
      "Referer": wiki ? "https://zh.wikipedia.org/" : "https://www.amap.com/",
      "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
    }
  };

  if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) {
    fetchOptions.signal = AbortSignal.timeout(12000);
  }

  const upstream = await fetch(target, fetchOptions);

  if (!upstream.ok) {
    return sendJson(res, upstream.status, {
      error: `图片源返回 ${upstream.status}`
    });
  }

  const contentType = upstream.headers.get("content-type") || "";

  if (!/^image\//i.test(contentType)) {
    return sendJson(res, 502, { error: "图片源没有返回有效图片" });
  }

  const buffer = Buffer.from(await upstream.arrayBuffer());

  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": buffer.length,
    "Cache-Control": "public, max-age=86400",
    "Access-Control-Allow-Origin": "*"
  });

  res.end(buffer);
}
const extrasCache = new Map();
const EXTRAS_CACHE_TTL = 30 * 60 * 1000;

function extraText(value) {
  return typeof value === 'string' ? value : '';
}

function extraCityCode(geo) {
  const adcode = String(geo?.adcode || '');

  if (adcode.length >= 6) {
    return adcode.slice(0, 4) + '00';
  }

  return adcode;
}

function extraPhotos(poi) {
  return (Array.isArray(poi.photos) ? poi.photos : [])
    .map(item => typeof item === 'string' ? item : item?.url)
    .map(url => {
      const text = extraText(url).trim();
      if (!text) return '';
      if (text.startsWith('//')) return `https:${text}`;
      return /^https?:\/\//i.test(text) ? text : '';
    })
    .filter(Boolean)
    .slice(0, 6);
}

function extraRating(poi) {
  const rating = poi?.biz_ext?.rating;

  if (Array.isArray(rating)) return rating[0] || '';
  return rating || '';
}

function cleanExtraPoi(poi) {
  return {
    name: extraText(poi.name),
    address: extraText(poi.address) || extraText(poi.pname),
    type: extraText(poi.type),
    location: extraText(poi.location),
    rating: extraRating(poi),
    photos: extraPhotos(poi)
  };
}

function normalizeExtraPois(pois) {
  const map = new Map();

  for (const poi of Array.isArray(pois) ? pois : []) {
    if (!poi || !poi.name) continue;

    const key = `${poi.name}|${extraText(poi.address)}`;
    if (!map.has(key)) map.set(key, cleanExtraPoi(poi));
  }

  return [...map.values()];
}
const EXTRA_QPS_DELAY = 420;

function extraSleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function extraAmap(endpoint, params) {
  let lastError;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await amap(endpoint, params);
    } catch (error) {
      lastError = error;

      if (
        !/CUQPS|QPS|LIMIT/i.test(error.message) ||
        attempt === 2
      ) {
        throw error;
      }

      await extraSleep(600 * (attempt + 1));
    }
  }

  throw lastError;
}
async function extraAround(center, keyword, type, radius, offset = 8) {
  if (!center) return [];

  try {
    const data = await extraAmap('place/around', {
      location: center,
      keywords: keyword,
      types: type,
      radius,
      offset,
      page: 1,
      extensions: 'all'
    });

    return normalizeExtraPois(data.pois);
  } catch (error) {
    console.warn(`周边查询失败：${keyword}`, error.message);
    return [];
  }
}

async function extraTextSearch(keyword, city, type, offset = 8) {
  try {
    const data = await extraAmap('place/text', {
      keywords: keyword,
      city,
      citylimit: 'true',
      types: type,
      offset,
      page: 1,
      extensions: 'all'
    });

    return normalizeExtraPois(data.pois);
  } catch (error) {
    console.warn(`城市查询失败：${keyword}`, error.message);
    return [];
  }
}

async function extraSearch(center, keyword, type, radius, city, offset = 8) {
  if (center) {
    const around = await extraAround(center, keyword, type, radius, offset);
    if (around.length) return around;
  }

  return extraTextSearch(keyword, city, type, offset);
}

function buildTravelTips(place, province, weather) {
  const tips = [];
  const destination = `${place || ''} ${province || ''}`;
  const month = new Date().getMonth() + 1;
  const temperature = Number.parseFloat(weather?.temperature || '');
  const weatherText = extraText(weather?.text);

  const isHongKong = /香港/.test(destination);
  const isMacau = /澳门/.test(destination);
  const isTaiwan = /台湾/.test(destination);
  const isWarmSouth =
    /海南|广东|广西|云南|福建|香港|澳门|台湾/.test(destination);

  if (
    Number.isFinite(temperature) &&
    temperature <= 10
  ) {
    tips.push('当地气温偏低：准备保暖外套、分层衣物、防滑鞋和雨具。');
  }

  if (
    Number.isFinite(temperature) &&
    temperature >= 26
  ) {
    tips.push('当地气温较高：带轻薄透气的衣物、防晒用品、饮用水和雨具。');
  }

  if (isWarmSouth && (month >= 11 || month <= 2)) {
    tips.push('南方或海岛冬季通常较温暖，但早晚和空调房可能偏凉：带短袖、薄外套、雨具、防晒和驱蚊用品。');
  }

  if (/雨|雷/.test(weatherText)) {
    tips.push('当地近期可能有降雨：带折叠伞或雨衣、防水袋，电子设备注意防潮。');
  }

  if (isHongKong || isMacau) {
    tips.push('跨境出行请提前核对有效证件、签注或入境许可，以官方最新规定为准。');
    tips.push('香港、澳门常见英式三脚插座，建议携带转换插头。');
    tips.push('提前开通漫游或购买当地流量包，并确认电子支付、银行卡和少量现金可用。');
  }

  if (isTaiwan) {
    tips.push('入出境证件要求可能变化，请提前核对官方最新规定。');
    tips.push('台湾常见两脚扁型插座、电压约 110V，按设备情况准备转换插头。');
    tips.push('提前开通漫游或购买当地流量包，并准备少量现金。');
  }

  tips.push('随身带好身份证件、手机充电器、充电宝和常用药品。');
  tips.push('提前保存酒店、交通和景点预约凭证，准备离线地图和紧急联系人。');

  return [...new Set(tips)];
}

async function handleCityExtras(res, url) {
  const place = String(url.searchParams.get('place') || '').trim();
  if (!place) return sendJson(res, 400, { error: '缺少 place 参数' });

  const cached = extrasCache.get(place);
  if (cached && Date.now() - cached.time < EXTRAS_CACHE_TTL) {
    return sendJson(res, 200, cached.data);
  }

  const geoData = await amap('geocode/geo', { address: place });
  const geo = geoData.geocodes?.[0];

  if (!geo) throw new Error('没有找到这个地点');

  const city =
    extraText(geo.city) ||
    extraText(geo.province) ||
    place;

  const province = extraText(geo.province);
  const center = extraText(geo.location);
  const cityCode = extraCityCode(geo);
  const searchCity = geo.adcode || city;

  let weather = null;

  try {
    const weatherData = await amap('weather/weatherInfo', {
      city: geo.adcode || city,
      extensions: 'base'
    });

    const live = weatherData.lives?.[0];

    if (live) {
      weather = {
        text: live.weather,
        temperature: live.temperature,
        wind: live.winddirection,
        humidity: live.humidity,
        updated: live.reporttime
      };
    }
  } catch (error) {
    console.warn('当地天气获取失败：', error.message);
  }

    const foods = await extraSearch(
    center, '美食', '050000', 12000, searchCity, 10
  );
  await extraSleep(EXTRA_QPS_DELAY);

  const historySites = await extraSearch(
    center, '历史遗迹', '110000', 50000, searchCity, 8
  );
  await extraSleep(EXTRA_QPS_DELAY);

  const museums = await extraSearch(
    center, '博物馆', '110000', 50000, searchCity, 8
  );
  await extraSleep(EXTRA_QPS_DELAY);

  const sights = await extraSearch(
    center, '景点', '110000', 50000, searchCity, 10
  );
  await extraSleep(EXTRA_QPS_DELAY);

  const hotels = await extraSearch(
    center, '酒店', '100000', 15000, searchCity, 10
  );

  const history = normalizeExtraPois([
    ...historySites,
    ...museums
  ]).slice(0, 8);

  const data = {
    place,
    city,
    province,
    center,
    weather,
    foods: foods.slice(0, 8),
    history,
    sights: sights.slice(0, 8),
    hotels: hotels.slice(0, 8),
    tips: buildTravelTips(place, province, weather),
    source: 'amap',
    updatedAt: new Date().toLocaleString()
  };

  extrasCache.set(place, { time: Date.now(), data });
  sendJson(res, 200, data);
}
function combineRoutePolylines(parts) {
  const points = [];

  for (const part of parts || []) {
    if (!part) continue;

    for (const pair of String(part).split(';')) {
      const [lng, lat] = pair.split(',').map(Number);

      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;

      const last = points[points.length - 1];
      if (!last || last[0] !== lng || last[1] !== lat) {
        points.push([lng, lat]);
      }
    }
  }

  if (points.length <= 100) return points;

  const sampled = [];
  const step = Math.ceil((points.length - 1) / 100);

  for (let i = 0; i < points.length; i += step) {
    sampled.push(points[i]);
  }

  const last = points[points.length - 1];
  const sampledLast = sampled[sampled.length - 1];

  if (
    !sampledLast ||
    sampledLast[0] !== last[0] ||
    sampledLast[1] !== last[1]
  ) {
    sampled.push(last);
  }

  return sampled;
}

function getTransitPolyline(transit) {
  const parts = [];

  for (const segment of transit.segments || []) {
    if (segment.walking) {
      for (const step of segment.walking.steps || []) {
        if (step.polyline) parts.push(step.polyline);
      }
    }

    const busline = segment.bus?.buslines?.[0];
    if (busline?.polyline) {
      parts.push(busline.polyline);
    }
  }

  return combineRoutePolylines(parts);
}

function getDrivingPolyline(path) {
  return combineRoutePolylines(
    (path.steps || []).map(step => step.polyline).filter(Boolean)
  );
}
function transitSteps(transit) {
function combineRoutePolylines(parts) {
  const points = [];

  for (const part of parts || []) {
    if (!part) continue;

    for (const pair of String(part).split(';')) {
      const [lng, lat] = pair.split(',').map(Number);

      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;

      const last = points[points.length - 1];
      if (!last || last[0] !== lng || last[1] !== lat) {
        points.push([lng, lat]);
      }
    }
  }

  if (points.length <= 100) return points;

  const sampled = [];
  const step = Math.ceil((points.length - 1) / 100);

  for (let i = 0; i < points.length; i += step) {
    sampled.push(points[i]);
  }

  const last = points[points.length - 1];
  const sampledLast = sampled[sampled.length - 1];

  if (
    !sampledLast ||
    sampledLast[0] !== last[0] ||
    sampledLast[1] !== last[1]
  ) {
    sampled.push(last);
  }

  return sampled;
}

function getTransitPolyline(transit) {
  const parts = [];

  for (const segment of transit.segments || []) {
    if (segment.walking) {
      for (const step of segment.walking.steps || []) {
        if (step.polyline) parts.push(step.polyline);
      }
    }

    const busline = segment.bus?.buslines?.[0];
    if (busline?.polyline) {
      parts.push(busline.polyline);
    }
  }

  return combineRoutePolylines(parts);
}

function getDrivingPolyline(path) {
  return combineRoutePolylines(
    (path.steps || []).map(step => step.polyline).filter(Boolean)
  );
}
  const steps = [];

  for (const segment of transit.segments || []) {
    const walking = segment.walking;

    if (walking) {
      const distance = Math.round(Number(walking.distance) || 0);
      steps.push(distance > 0 ? `步行约 ${distance} 米` : '步行换乘');
    }

    const buslines = segment.bus?.buslines || [];

    if (buslines.length) {
      const line = buslines[0];
      const fromStop = extraText(line.departure_stop?.name);
      const toStop = extraText(line.arrival_stop?.name);

      steps.push(
        `乘坐 ${extraText(line.name) || '公共交通'}` +
        (fromStop ? `：${fromStop}` : '') +
        (toStop ? ` → ${toStop}` : '')
      );
    }

    if (segment.railway?.name) {
      steps.push(`乘坐 ${segment.railway.name}`);
    }
  }

  return steps.slice(0, 16);
}

function amapNavigationLink(destination, name) {
  if (!destination) return 'https://www.amap.com/';

  return (
    'https://uri.amap.com/navigation?' +
    `to=${encodeURIComponent(destination)},${encodeURIComponent(name || '目的地')}` +
    '&mode=bus&policy=1&src=shiguangxia&coordinate=gaode&callnative=0'
  );
}

async function handleRoutePlan(res, url) {
  const from = String(url.searchParams.get('from') || '').trim();
  const to = String(url.searchParams.get('to') || '').trim();
  const toAddress = String(url.searchParams.get('toAddress') || '').trim();
  const originParam = String(url.searchParams.get('origin') || '').trim();
  const datetime = String(url.searchParams.get('datetime') || '').trim();

  if (!to) return sendJson(res, 400, { error: '缺少目的地' });
  if (!from && !originParam) {
    return sendJson(res, 400, { error: '请填写出发地或使用当前位置' });
  }

  let origin = '';
  let fromCode = '';
  let fromName = from || '当前位置';

  if (/^[-+]?\d+(\.\d+)?,[-+]?\d+(\.\d+)?$/.test(originParam)) {
    origin = originParam;
  } else {
    const fromGeoData = await amap('geocode/geo', { address: from });
    const fromGeo = fromGeoData.geocodes?.[0];

    if (!fromGeo) throw new Error('没有找到出发地');

    origin = extraText(fromGeo.location);
    fromCode = extraCityCode(fromGeo);
    fromName = from;
  }

  const toGeoData = await amap('geocode/geo', {
    address: toAddress || to
  });
  const toGeo = toGeoData.geocodes?.[0];

  if (!toGeo) throw new Error('没有找到目的地');

  const destination = extraText(toGeo.location);
  const toCode = extraCityCode(toGeo);
  const destinationName =
    extraText(toGeo.formatted_address) ||
    extraText(toGeo.city) ||
    to;

  if (!origin || !destination) {
    throw new Error('起点或终点坐标不足');
  }

  const dateTimeMatch = datetime.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/
  );

  const transitParams = {
    origin,
    destination,
    strategy: 0,
    nightflag: 0
  };

  if (fromCode) transitParams.city = fromCode;
  if (toCode) transitParams.cityd = toCode;

  if (dateTimeMatch) {
    transitParams.date =
      `${dateTimeMatch[1]}${dateTimeMatch[2]}${dateTimeMatch[3]}`;
    transitParams.time =
      `${dateTimeMatch[4]}${dateTimeMatch[5]}`;
  }

  const [transitResult, drivingResult] = await Promise.allSettled([
    amap('direction/transit/integrated', transitParams),
    amap('direction/driving', {
      origin,
      destination,
      strategy: 0,
      extensions: 'all'
    })
  ]);

  const routes = [];

  if (
    transitResult.status === 'fulfilled' &&
    Array.isArray(transitResult.value?.route?.transits)
  ) {
    const transits = transitResult.value.route.transits.slice(0, 4);
    const costs = transits.map(item => Number(item.cost)).filter(
      value => Number.isFinite(value) && value > 0
    );
    const minimumCost = costs.length ? Math.min(...costs) : null;

    transits.forEach((transit, index) => {
      const cost = Number(transit.cost);
      const route = {
        id: `transit-${index}`,
        mode: 'transit',
        title: '公共交通方案',
        durationMin: Math.max(
          1,
          Math.round((Number(transit.duration) || 0) / 60)
        ),
       steps: transitSteps(transit),
polyline: getTransitPolyline(transit),
lowestFare:
          minimumCost !== null &&
          Number.isFinite(cost) &&
          cost === minimumCost,
        source: '高德地图'
      };

      routes.push(route);
    });
  }

  if (
    drivingResult.status === 'fulfilled' &&
    Array.isArray(drivingResult.value?.route?.paths) &&
    drivingResult.value.route.paths[0]
  ) {
    const path = drivingResult.value.route.paths[0];

    routes.push({
      id: 'driving-0',
      mode: 'driving',
      title: '驾车方案',
      durationMin: Math.max(
        1,
        Math.round((Number(path.duration) || 0) / 60)
      ),
      distanceKm: Number(
        ((Number(path.distance) || 0) / 1000).toFixed(1)
      ),
      steps: (path.steps || [])
        .map(step => extraText(step.instruction))
        .filter(Boolean)
        .slice(0, 12),
      polyline: getDrivingPolyline(path),
lowestFare: false,
source: '高德地图'
    });
  }

  routes.sort((first, second) =>
    first.durationMin - second.durationMin
  );

  if (routes.length) {
    routes[0].fastest = true;
  }

  sendJson(res, 200, {
    from: fromName,
    to,
    destination,
    destinationName,
    routes,
    message: routes.length
      ? '已在可选方案中按耗时排序。'
      : '高德暂时没有查到可用路线，请使用下方官方平台继续查询。',
    links: {
      amap: amapNavigationLink(destination, to),
      train: 'https://www.12306.cn/index/',
      ctrip: 'https://www.ctrip.com/',
      qunar: 'https://www.qunar.com/'
    },
    updatedAt: new Date().toLocaleString()
  });
}
const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);

  try {
    if (url.pathname === "/api/health" && req.method === "GET") {
      return await handleHealth(res);
    }

    if (url.pathname === "/api/image" && req.method === "GET") {
      return await handleImageProxy(res, url);
    }

    if (url.pathname === "/api/map" && req.method === "GET") {
      return await handleMapGeo(res, url);
    }

    if (url.pathname === "/api/streets" && req.method === "GET") {
      return await handleStreets(res, url);
    }

    if (url.pathname === "/api/regions" && req.method === "GET") {
      return await handleRegions(res, url);
    }

    if (url.pathname === "/api/city-guide" && req.method === "GET") {
if (url.pathname === "/api/city-extras" && req.method === "GET") {
  return await handleCityExtras(res, url);
}

if (url.pathname === "/api/route-plan" && req.method === "GET") {
  return await handleRoutePlan(res, url);
}
      return await handleCityGuide(res, url);
    }

    if (url.pathname === "/api/plan" && req.method === "POST") {
      return await handlePlan(req, res);
    }
if (url.pathname === "/api/city-extras" && req.method === "GET") {
  return await handleCityExtras(res, url);
}

if (url.pathname === "/api/route-plan" && req.method === "GET") {
  return await handleRoutePlan(res, url);
}
    if (url.pathname.startsWith("/api/")) {
      return sendJson(res, 404, { error: "接口不存在" });
    }

    const requested = decodeURIComponent(
      url.pathname === "/" ? "/index.html" : url.pathname
    );
    const filePath = path.resolve(ROOT, "." + requested);

    if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
      return sendJson(res, 403, { error: "禁止访问" });
    }

    const baseName = path.basename(filePath).toLowerCase();
    const extension = path.extname(filePath).toLowerCase();

    if (
      baseName.startsWith(".") ||
      STATIC_BLOCKLIST.has(baseName) ||
      !STATIC_ALLOWED_EXTENSIONS.has(extension)
    ) {
      return sendJson(res, 404, { error: "文件不存在" });
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      return sendJson(res, 404, { error: "文件不存在" });
    }

    res.writeHead(200, {
      "Content-Type":
        MIME[path.extname(filePath).toLowerCase()] ||
        "application/octet-stream",
      "Cache-Control": "no-cache"
    });

    fs.createReadStream(filePath).pipe(res);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: error.message || "服务器内部错误" });
  }
});

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("拾光匣本地服务已启动");
  const displayHost = HOST === "0.0.0.0" ? "127.0.0.1" : HOST;
  console.log(`监听：${HOST}:${PORT}`);
  console.log(`本机打开：http://${displayHost}:${PORT}/index.html`);
  console.log(`高德 Key：${AMAP_KEY ? "已配置" : "未配置"}`);
  console.log(`DeepSeek Key：${DEEPSEEK_KEY ? "已配置" : "未配置"}`);
  console.log("全国多地区推荐、港澳台详细资料：已启用");
  console.log("");
});
