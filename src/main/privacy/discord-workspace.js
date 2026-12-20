'use strict';

// Logical names deliberately have no hyphen. The session guard uses the
// final partition component to reject requests from dormant profiles.
const groups = ['default','work','social','research'];
const slots = groups.flatMap(group => Array.from({length:5},(_,i)=>({
  id: i ? group+(i+1) : group, group,
  label:group[0].toUpperCase()+group.slice(1)+' '+(i+1),
  short:group[0].toUpperCase()+(i+1)
})));
const initialTabs = () => slots.map(({id})=>({url:'https://discord.com/app',title:'Discord',container:id}));
module.exports = {groups,slots,initialTabs};
