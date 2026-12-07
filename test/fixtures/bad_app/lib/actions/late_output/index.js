const { EventEmitter } = require('events');

setTimeout(() => console.log('late'), 0);
Promise.resolve().then(() => console.log('micro'));
Promise.reject(new Error('token fetch failed'));
process.nextTick(() => new EventEmitter().emit('error', new Error('socket closed')));
setInterval(() => {}, 1000);

exports.meta = { name: 'Late output', action_fields: { fields: [] } };
