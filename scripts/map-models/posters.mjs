/** 轮换的宣传海报：引用的特效树 → 每处一个位置（现成的矩阵）和轮换的图片 */
const isObject = (value) => value !== null && typeof value === 'object';
function* nodesIn(root, seen = new Set()) {
  if (!isObject(root) || seen.has(root)) return;
  seen.add(root);
  yield root;
  for (const child of Object.values(root)) yield* nodesIn(child, seen);
}
const black = (path) => path.toLowerCase().replace(/\.red$/, '.black');

/**
 * 控制器才会打开的 `Display` 直接打开；轮换的容器换成它的第一张，其余只记图片。
 * @param tree 刚解出来的树，会被改动
 * @param load 路径 → 解出来的树，没有时是 undefined
 * @returns 图片路径的列表，顺序和树里容器的顺序相同
 */
export async function unrollPosters(tree, load) {
  const sets = [];
  let offset = 0;
  for (const node of [...nodesIn(tree)]) {
    if (node.name === 'Display' && node.display === false) node.display = true;
    if (node._type !== 'EveChildProceduralContainer') continue;
    const children = await Promise.all(
      (node.selectionMethod?.parameters ?? []).map(
        (p) => p.child?.resPath && load(black(p.child.resPath)),
      ),
    );
    const images = [];
    let first;
    for (const child of children) {
      const mesh = child && [...nodesIn(child)].find((n) => n.name === 'The_Advertisement');
      const image = mesh?.mesh?.additiveAreas?.[0]?.effect?.resources?.find(
        (r) => r.name === 'DiffuseMap1',
      );
      if (!image?.resourcePath) continue;
      images.push(image.resourcePath.toLowerCase());
      first ??= child;
    }
    if (!first) continue;
    // 编号是各文件自己的，换成不会和外面撞上的
    offset += 100000;
    for (const inner of nodesIn(first)) {
      if (inner._id !== undefined) inner._id += offset;
      if (inner._ref !== undefined) inner._ref += offset;
    }
    delete node.selectionMethod;
    Object.assign(node, { _type: 'EveChildContainer', objects: [first] });
    sets.push(images);
  }
  delete tree.curveSets;
  delete tree.controllers;
  return sets;
}
