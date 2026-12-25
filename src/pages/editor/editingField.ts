// 編集中の入力欄を確定する。入力欄は離れたとき（blur）に確定するが、ブラウザが blur を起こすのは pointerdown の処理が終わった後なので、
// 選択を pointerdown で変える操作では、変える前にこれを呼ぶ。呼ばないと、入力した値が消えるか、新しく選んだものに付く。
export function commitEditingField() {
  const active = document.activeElement;
  if (active && /^(input|textarea)$/i.test(active.tagName)) (active as HTMLElement).blur();
}
