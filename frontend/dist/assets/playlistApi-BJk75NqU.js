import{t as l,u as s,a as t}from"./index-bOc4CIP8.js";/**
 * @license lucide-react v0.468.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const y=l("Trash2",[["path",{d:"M3 6h18",key:"d0wm0j"}],["path",{d:"M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6",key:"4alrt4"}],["path",{d:"M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2",key:"v07s0e"}],["line",{x1:"10",x2:"10",y1:"11",y2:"17",key:"1uufr5"}],["line",{x1:"14",x2:"14",y1:"11",y2:"17",key:"xtxkd"}]]),o={list:async(a={})=>s(await t.get("/playlists",{params:a})),detail:async a=>s(await t.get(`/playlists/${a}`)),create:async a=>s(await t.post("/playlists",a)),update:async(a,i)=>s(await t.put(`/playlists/${a}`,i)),remove:async a=>s(await t.delete(`/playlists/${a}`)),tracks:async(a,i)=>s(await t.patch(`/playlists/${a}/tracks`,i)),save:async a=>s(await t.post(`/playlists/${a}/save`)),addCollaborator:async(a,i)=>s(await t.post(`/playlists/${a}/collaborators`,i)),importToRoomQueue:async(a,i)=>s(await t.post(`/rooms/${a}/queue/import-playlist`,{playlistId:i})),saveRoomHistory:async(a,i)=>s(await t.post(`/rooms/${a}/save-as-playlist`,i))};export{y as T,o as p};
