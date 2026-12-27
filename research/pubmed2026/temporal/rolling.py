from repeated import TGAT,GraphMixer,test,train
import sys
for t in range(2001,2022,4):
    arch={'tg':TGAT,'gm':GraphMixer}[sys.argv[1]]
    prefix=f'{sys.argv[1]}{t}_'
    test(train(42,arch,prefix,t-4),prefix,t)
