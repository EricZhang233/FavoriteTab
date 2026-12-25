// Snapshot of https://v1.jinrishici.com/ (the "all" option is localized separately).
export const poetryCategories = [
    ['抒情', 'shuqing'],
    ['四季', 'siji'],
    ['山水', 'shanshui'],
    ['天气', 'tianqi'],
    ['人物', 'renwu'],
    ['人生', 'rensheng'],
    ['生活', 'shenghuo'],
    ['节日', 'jieri'],
    ['动物', 'dongwu'],
    ['植物', 'zhiwu'],
    ['食物', 'shiwu'],
    ['抒情-爱情', 'shuqing/aiqing'],
    ['抒情-友情', 'shuqing/youqing'],
    ['抒情-离别', 'shuqing/libie'],
    ['抒情-思念', 'shuqing/sinian'],
    ['抒情-思乡', 'shuqing/sixiang'],
    ['抒情-伤感', 'shuqing/shanggan'],
    ['抒情-孤独', 'shuqing/gudu'],
    ['抒情-闺怨', 'shuqing/guiyuan'],
    ['抒情-悼亡', 'shuqing/daowang'],
    ['抒情-怀古', 'shuqing/huaigu'],
    ['抒情-爱国', 'shuqing/aiguo'],
    ['抒情-感恩', 'shuqing/ganen'],
    ['四季-春天', 'siji/chuntian'],
    ['四季-夏天', 'siji/xiatian'],
    ['四季-秋天', 'siji/qiutian'],
    ['四季-冬天', 'siji/dongtian'],
    ['山水-庐山', 'shanshui/lushan'],
    ['山水-泰山', 'shanshui/taishan'],
    ['山水-江河', 'shanshui/jianghe'],
    ['山水-长江', 'shanshui/changjiang'],
    ['山水-黄河', 'shanshui/huanghe'],
    ['山水-西湖', 'shanshui/xihu'],
    ['山水-瀑布', 'shanshui/pubu'],
    ['天气-写风', 'tianqi/xiefeng'],
    ['天气-写云', 'tianqi/xieyun'],
    ['天气-写雨', 'tianqi/xieyu'],
    ['天气-写雪', 'tianqi/xiexue'],
    ['天气-彩虹', 'tianqi/caihong'],
    ['天气-太阳', 'tianqi/taiyang'],
    ['天气-月亮', 'tianqi/yueliang'],
    ['天气-星星', 'tianqi/xingxing'],
    ['人物-女子', 'renwu/nvzi'],
    ['人物-父亲', 'renwu/fuqin'],
    ['人物-母亲', 'renwu/muqin'],
    ['人物-老师', 'renwu/laoshi'],
    ['人物-儿童', 'renwu/ertong'],
    ['人生-励志', 'rensheng/lizhi'],
    ['人生-哲理', 'rensheng/zheli'],
    ['人生-青春', 'rensheng/qingchun'],
    ['人生-时光', 'rensheng/shiguang'],
    ['人生-梦想', 'rensheng/mengxiang'],
    ['人生-读书', 'rensheng/dushu'],
    ['人生-战争', 'rensheng/zhanzheng'],
    ['生活-乡村', 'shenghuo/xiangcun'],
    ['生活-田园', 'shenghuo/tianyuan'],
    ['生活-边塞', 'shenghuo/biansai'],
    ['生活-写桥', 'shenghuo/xieqiao'],
    ['节日-春节', 'jieri/chunjie'],
    ['节日-元宵节', 'jieri/yuanxiaojie'],
    ['节日-寒食节', 'jieri/hanshijie'],
    ['节日-清明节', 'jieri/qingmingjie'],
    ['节日-端午节', 'jieri/duanwujie'],
    ['节日-七夕节', 'jieri/qixijie'],
    ['节日-中秋节', 'jieri/zhongqiujie'],
    ['节日-重阳节', 'jieri/chongyangjie'],
    ['动物-写鸟', 'dongwu/xieniao'],
    ['动物-写马', 'dongwu/xiema'],
    ['动物-写猫', 'dongwu/xiemao'],
    ['植物-梅花', 'zhiwu/meihua'],
    ['植物-梨花', 'zhiwu/lihua'],
    ['植物-桃花', 'zhiwu/taohua'],
    ['植物-荷花', 'zhiwu/hehua'],
    ['植物-菊花', 'zhiwu/juhua'],
    ['植物-柳树', 'zhiwu/liushu'],
    ['植物-叶子', 'zhiwu/yezi'],
    ['植物-竹子', 'zhiwu/zhuzi'],
    ['食物-写酒', 'shiwu/xiejiu'],
    ['食物-写茶', 'shiwu/xiecha'],
    ['食物-荔枝', 'shiwu/lizhi'],
];

let refresh;
export function extraCategories() {
    return refresh ??= fetch('https://v1.jinrishici.com/', {
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(5000),
    }).then(async response => {
        if (!response.ok) throw Error();
        const { list } = await response.json();
        const known = new Set(['all', ...poetryCategories.map(([, path]) => path)]);
        const extra = [];
        for (const entry of list) {
            for (const [name, value] of Object.entries(entry ?? {})) {
                if (typeof value !== 'string' || !URL.canParse(value)) continue;
                const path = new URL(value).pathname.slice(1);
                if (known.has(path) || !/^[a-z]+(\/[a-z]+)?$/.test(path)) continue;
                known.add(path);
                extra.push([name, path]);
            }
        }
        return extra;
    }).catch(() => []);
}
