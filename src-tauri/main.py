from pybricks.hubs import TechnicHub
from pybricks.tools import wait

hub = TechnicHub()

while True:
    print(hub.battery.voltage())
    wait(100)

















    