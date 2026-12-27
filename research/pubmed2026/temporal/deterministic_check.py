from benchmark import GraphMixer,train,T
m=train(42,GraphMixer,'check_')
original=T.load('weights.pt',weights_only=True)
assert all(T.equal(original[k],v) for k,v in m.state_dict().items())
print('GraphMixer seed 42: identical parameters')
